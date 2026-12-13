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
  usage: { items: RunUsageItem[] }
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

// ---- M3 选题 Run ----

export interface RunUsageItem {
  run_id: number
  kind: 'topic' | 'script'
  label: string
  captured_at: string
}

export interface RunStartOut {
  id: number
  status: string
}

export interface NodeLogItem {
  seq: number
  node_name: string
  status: 'pending' | 'running' | 'success' | 'failed' | 'blocked' | 'skipped'
  retry_count: number
  error: string | null
  started_at: string | null
  finished_at: string | null
  duration_ms: number | null
}

export interface RunDetail {
  id: number
  kind: 'topic' | 'script'
  status: 'queued' | 'running' | 'success' | 'partial' | 'blocked' | 'failed'
  low_confidence: boolean
  error_code: string | null
  result: {
    collected?: { snapshot_id: number; title: string; account: string; metrics: ArticleMetrics; word_count: number }[]
    skeletons?: { snapshot_id: number; title: string; layers: Record<string, string>; missing: string[] }[]
    clusters?: { name: string; rationale: string; pain_nos: number[] }[]
    drafts_progress?: { round: number; produced: number; note?: string }
    total_cards?: number
    qualified_cards?: number
    admitted?: number
    blocked_ids?: number[]
    discarded_low_score?: number
    retry_rounds?: number
    error?: string
  }
  token_usage: number
  started_at: string | null
  finished_at: string | null
  nodes: NodeLogItem[]
}

export interface RunListItem {
  id: number
  kind: 'topic' | 'script'
  status: RunDetail['status']
  low_confidence: boolean
  error_code: string | null
  started_at: string | null
  finished_at: string | null
  token_usage: number
  progress: { done: number; total: number }
}

export interface RunListResponse {
  items: RunListItem[]
  total: number
  page: number
  page_size: number
}

export interface CardTitle {
  type: '冲突' | '利益' | '好奇' | string
  text: string
}

export interface CardRisk {
  source: 'model' | 'system'
  text: string
}

export interface TopicCard {
  id: number
  display_no: string
  run_id: number
  type_id: number | null
  seq: number
  claim: string
  titles: CardTitle[]
  angle: { others: string; mine: string }
  pain_refs: { no: number; text: string }[]
  ref_snapshots: { snapshot_id: number; borrowed_layer?: string }[]
  scores: {
    pain: number
    diff: number
    talk: number
    hook: number
    reasons: Record<string, string>
    total: number
  }
  risks: CardRisk[]
  status: 'candidate' | 'blocked' | 'adopted' | 'generating' | 'generated'
  blocked_reason: string | null
}

export interface RunTopicsResponse {
  items: TopicCard[]
  total_cards: number
}

export interface TopicListItem {
  id: number
  display_no: string
  claim: string
  type_id: number | null
  type_name: string | null
  scores: TopicCard['scores']
  generated_count: number
  last_generated_at: string | null
  status: 'adopted' | 'generating' | 'generated'
}

export interface TopicListResponse {
  items: TopicListItem[]
  total: number
  page: number
  page_size: number
}

export interface TopicDetail extends TopicListItem {
  run_id: number
  seq: number
  titles: CardTitle[]
  angle: { others: string; mine: string }
  pain_refs: { no: number; text: string }[]
  ref_snapshots: { snapshot_id: number; borrowed_layer?: string }[]
  risks: CardRisk[]
  generated_articles: unknown[]
  created_at: string
}

export interface CollectionWishlist {
  shortfall: number
  suggested_keywords: string[]
  suggested_accounts: string[]
  missing_fields: { missing_metrics: number; missing_publish_date: number }
}

export interface RunStartBody {
  competitor_ids: number[]
  history_ids: number[]
  type_id: number
  account?: string
  direction?: string
  card_count: number
}
