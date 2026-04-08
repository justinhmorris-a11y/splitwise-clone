-- ============================================
-- SplitEasy Database Schema
-- Run this in Supabase SQL Editor
-- ============================================

-- 1. Profiles table (extends Supabase auth.users)
create table profiles (
  id uuid references auth.users on delete cascade primary key,
  name text,
  email text,
  created_at timestamp with time zone default now()
);

-- Auto-create profile when user signs up
create or replace function handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    new.raw_user_meta_data->>'name',
    new.email
  );
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure handle_new_user();

-- 2. Groups table
create table groups (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  base_currency text not null default 'GBP',
  image_url text,
  created_by uuid references profiles(id),
  created_at timestamp with time zone default now()
);

-- 3. Group members table
create table group_members (
  id uuid default gen_random_uuid() primary key,
  group_id uuid references groups(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  joined_at timestamp with time zone default now(),
  unique(group_id, user_id)
);

-- 4. Expenses table
create table expenses (
  id uuid default gen_random_uuid() primary key,
  group_id uuid references groups(id) on delete cascade,
  description text not null,
  amount decimal(12, 2) not null,
  currency text not null default 'GBP',
  paid_by uuid references profiles(id),
  created_at timestamp with time zone default now()
);

-- 5. Expense participants table
-- user_id OR invitation_id must be set (not both) — ep_one_identity constraint enforces this
create table expense_participants (
  id uuid default gen_random_uuid() primary key,
  expense_id uuid references expenses(id) on delete cascade,
  user_id uuid references profiles(id),
  invitation_id uuid references invitations(id) on delete set null,
  share_amount decimal(12, 2) not null,
  constraint ep_one_identity check (
    (user_id is not null and invitation_id is null) or
    (user_id is null and invitation_id is not null)
  ),
  unique nulls not distinct (expense_id, user_id),
  unique nulls not distinct (expense_id, invitation_id)
);

-- ============================================
-- Row Level Security (RLS) Policies
-- ============================================

alter table profiles enable row level security;
alter table groups enable row level security;
alter table group_members enable row level security;
alter table expenses enable row level security;
alter table expense_participants enable row level security;

-- Profiles: users can read all profiles, update their own
create policy "Profiles are viewable by everyone" on profiles for select using (true);
create policy "Users can update own profile" on profiles for update using (auth.uid() = id);

-- Groups: members can see their groups
create policy "Group members can view groups" on groups for select
  using (id in (select group_id from group_members where user_id = auth.uid()));
create policy "Authenticated users can create groups" on groups for insert
  with check (auth.uid() = created_by);

-- Group members: members can see other members in their groups
create policy "Members can view group members" on group_members for select
  using (group_id in (select group_id from group_members where user_id = auth.uid()));
create policy "Group creators can add members" on group_members for insert
  with check (
    group_id in (select id from groups where created_by = auth.uid())
    or user_id = auth.uid()
  );

-- Expenses: group members can see expenses
create policy "Group members can view expenses" on expenses for select
  using (group_id in (select group_id from group_members where user_id = auth.uid()));
create policy "Group members can add expenses" on expenses for insert
  with check (group_id in (select group_id from group_members where user_id = auth.uid()));

-- Expense participants
create policy "Members can view expense participants" on expense_participants for select
  using (expense_id in (
    select e.id from expenses e
    join group_members gm on gm.group_id = e.group_id
    where gm.user_id = auth.uid()
  ));
create policy "Members can add expense participants" on expense_participants for insert
  with check (expense_id in (
    select e.id from expenses e
    join group_members gm on gm.group_id = e.group_id
    where gm.user_id = auth.uid()
  ));

-- ============================================
-- Invite System (run after initial schema)
-- ============================================

-- 6. Invitations table
-- Rows persist after acceptance (they are the ghost member's identity anchor)
create table invitations (
  id uuid default gen_random_uuid() primary key,
  group_id uuid references groups(id) on delete cascade,
  email text not null,
  name text,
  invited_by uuid references profiles(id),
  invited_at timestamp with time zone default now(),
  accepted_at timestamp with time zone,
  unique(group_id, email)
);

alter table invitations enable row level security;

-- Anyone (including unauthenticated) can read an invitation by its token ID
create policy "Invitations are publicly readable" on invitations for select using (true);

-- Group members can create invitations
create policy "Group members can create invitations" on invitations for insert
  with check (group_id in (select group_id from group_members where user_id = auth.uid()));

-- Invitees can mark invitations as accepted (matched by their profile email)
create policy "Invitees can accept invitations" on invitations for update
  using (email = (select email from profiles where id = auth.uid()));

-- Update group_members insert policy to also allow joining via a valid invitation.
-- Drop the old policy first, then recreate it.
drop policy if exists "Group creators can add members" on group_members;

create policy "Group creators can add members" on group_members for insert
  with check (
    -- Group creator can add anyone
    group_id in (select id from groups where created_by = auth.uid())
    or
    -- User can add themselves when a valid (unaccepted) invitation exists for their email
    (
      user_id = auth.uid()
      and group_id in (
        select group_id from invitations
        where email = (select email from profiles where id = auth.uid())
        and accepted_at is null
      )
    )
  );

-- Allow group members to delete other members (for the remove member feature)
create policy "Group creators can remove members" on group_members for delete
  using (group_id in (select id from groups where created_by = auth.uid()));

-- ============================================
-- Ghost Participant Migration Function
-- Called when an invited (ghost) user signs up,
-- transferring their expense_participants rows to their real user account.
-- ============================================
create or replace function migrate_ghost_participants(
  p_invitation_id uuid,
  p_user_id uuid
) returns void language plpgsql security definer as $$
begin
  update expense_participants
  set user_id = p_user_id, invitation_id = null
  where invitation_id = p_invitation_id
    and expense_id not in (
      select expense_id from expense_participants where user_id = p_user_id
    );
  -- Remove ghost rows where the real user is already a direct participant (edge case)
  delete from expense_participants where invitation_id = p_invitation_id;
end;
$$;

-- ============================================
-- Ghost Payers + Admin Member Photos (run after invite system)
-- ============================================

-- Allow ghost members as payers on expenses
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS paid_by_invitation_id uuid REFERENCES invitations(id) ON DELETE SET NULL;

-- Make paid_by nullable so ghost payer rows don't need it
ALTER TABLE expenses ALTER COLUMN paid_by DROP NOT NULL;

-- Allow group members to update and delete expenses
DROP POLICY IF EXISTS "Group members can update expenses" ON expenses;
CREATE POLICY "Group members can update expenses" ON expenses FOR UPDATE
  USING (group_id IN (SELECT group_id FROM group_members WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Group members can delete expenses" ON expenses;
CREATE POLICY "Group members can delete expenses" ON expenses FOR DELETE
  USING (group_id IN (SELECT group_id FROM group_members WHERE user_id = auth.uid()));

-- Allow expense participants to be deleted (needed for edit and delete expense flows)
DROP POLICY IF EXISTS "Members can delete expense participants" ON expense_participants;
CREATE POLICY "Members can delete expense participants" ON expense_participants FOR DELETE
  USING (expense_id IN (
    SELECT e.id FROM expenses e
    JOIN group_members gm ON gm.group_id = e.group_id
    WHERE gm.user_id = auth.uid()
  ));

-- Avatar URL on profiles (for member photo upload)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url text;

-- Avatar URL on invitations (for admin setting ghost member photos)
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS avatar_url text;

-- Allow group members to update invitations (admin setting ghost photo)
DROP POLICY IF EXISTS "Group members can update invitations" ON invitations;
CREATE POLICY "Group members can update invitations" ON invitations FOR UPDATE
  USING (group_id IN (SELECT group_id FROM group_members WHERE user_id = auth.uid()));

-- Allow users to update their own profile (photo, name, etc.)
DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE
  USING (auth.uid() = id);

-- Soft-delete audit trail for expenses
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS deleted_at timestamp with time zone;

-- Allow group members to delete invitations (for remove ghost member)
DROP POLICY IF EXISTS "Group members can delete invitations" ON invitations;
CREATE POLICY "Group members can delete invitations" ON invitations FOR DELETE
  USING (group_id IN (SELECT group_id FROM group_members WHERE user_id = auth.uid()));

-- ============================================
-- Supabase Storage
-- Create a public bucket named 'group-images' in the Storage dashboard.
-- Policies: SELECT true (public), INSERT/DELETE auth.uid() IS NOT NULL
-- ============================================
