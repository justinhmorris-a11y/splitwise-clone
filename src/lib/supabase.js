import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://xuznemuiugbychnkujxr.supabase.co'
const supabaseKey = 'sb_publishable_SNdRT6Eqav_I3VTAvSm7Pw_woZ3aMPs'

export const supabase = createClient(supabaseUrl, supabaseKey)
