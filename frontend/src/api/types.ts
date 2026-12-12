/** API 类型（与后端 schemas 对齐）。 */
export interface TokenOut {
  token: string
  token_type: string
  username: string
  role: 'admin' | 'user'
  must_change_pwd: boolean
}

export interface MeInfo {
  username: string
  role: 'admin' | 'user'
  status: 'active' | 'disabled'
  must_change_pwd: boolean
  profile_completion: number
}

export interface MixedField {
  text: string
  tags: string[]
}

export interface ProfileData {
  track: string
  audience: string
  positioning: string
  boundary: MixedField
  language_habits: MixedField
  banned_words: string[]
  values_bottomline: string
  sensitive_topics: string[]
  speed_wpm: number
  max_sentence_len: number
  series_hooks: string
}

export interface AdminUser {
  id: number
  username: string
  role: 'admin' | 'user'
  status: 'active' | 'disabled'
  must_change_pwd: boolean
  profile_completion: number
  last_login_at: string | null
}
