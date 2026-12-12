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

// ---- M2 语料库 ----

export interface ArticleType {
  id: number
  name: string
  remark: string
  status: 'active' | 'inactive'
  usage_count: number
}

export interface ArticleMetrics {
  likes?: number
  collects?: number
  comments?: number
}

export interface DeconstructData {
  mode: 'history' | 'competitor'
  layers: Record<string, string>
  missing: string[]
  analyzed_at: string
  model: string
}

export interface ArticleListItem {
  id: number
  origin: 'history' | 'competitor' | 'generated'
  type_id: number | null
  type_name: string | null
  title: string
  published_date: string | null
  word_count: number
  est_duration_sec: number
  usage_count: number
  status: string
  account_name: string
  source_url: string
  metrics: ArticleMetrics
  deconstruct_missing: string[]
  low_confidence: boolean
}

export interface ArticleListResponse {
  items: ArticleListItem[]
  total: number
  page: number
  page_size: number
}

export interface ArticleDetail {
  id: number
  origin: 'history' | 'competitor' | 'generated'
  type_id: number | null
  type_name: string | null
  title: string
  content: string
  source_url: string
  account_name: string
  metrics: ArticleMetrics
  published_date: string | null
  word_count: number
  est_duration_sec: number
  deconstruct: DeconstructData | null
  deconstruct_status: 'pending' | 'running' | 'done' | 'failed'
  deconstruct_queued: boolean
  deconstruct_error: string | null
  status: string
  usage: { items: unknown[] }
  created_at: string
  updated_at: string
}

export interface ArticleWriteBody {
  origin?: 'history' | 'competitor'
  type_id: number | null
  title: string
  content: string
  source_url: string
  account_name: string
  metrics: ArticleMetrics
  published_date: string | null
}
