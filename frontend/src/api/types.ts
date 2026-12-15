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
  last_login_at: string | null
}

// ---- M6 工作台首页 ----

export interface SummaryOut {
  account: string
  track: string
  speed_wpm: number
  profile_updated_at: string | null
  pending_topic_cards: number
  pending_topic_run_id: number | null
  pending_drafts: number
  pending_draft_run_id: number | null
  low_confidence_runs: number
  corpus: {
    competitor: number
    history: number
    types: number
    unpublished_backup: number
  }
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
  // M5：origin=generated 行填充（P10 备选文章库）
  display_no?: string | null
  version_no?: number | null
  topic_id?: number | null
}

export interface ArticleListResponse {
  items: ArticleListItem[]
  total: number
  page: number
  page_size: number
}

export interface ArticleVersionBlock {
  version_no: number
  content: string
  paragraphs: { label: string; text: string; seconds?: number }[]
  indicator: ScriptIndicator
  structure_type: string
  structure_reason: string | null
  timing_ok: boolean
  prompt_card: PromptCardRowT[]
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
  version: ArticleVersionBlock | null // origin=generated 专属（M4）
  script_no: number | null // M5：generated 专用，P11 展示 S 编号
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
    // ---- M3 选题 ----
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
    // ---- M4 写稿 ----
    claim?: string
    claim_source?: string
    claim_candidates?: string[]
    claim_chosen?: string
    structures?: Record<EssayKey, StructureInfo>
    drafts?: Record<EssayKey, { label: string; text: string }[]>
    timing?: Record<EssayKey, TimingInfo>
    compliance?: Record<EssayKey, ComplianceInfo>
    articles?: Record<EssayKey, number | null>
    discarded_blocked?: number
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
  node_statuses: string[] // M5（拍板⑩）：P20 列表行节点方块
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
  archived: boolean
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
  generated_articles: TopicGeneratedArticle[] // M5 拍板⑬：真数据列表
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
  /** 验收优化（2026-12-13）：避开已发布内容（全部历史文章+已发布备选稿的主题），默认开 */
  avoid_published: boolean
  type_id: number
  account?: string
  direction?: string
  card_count: number
}

// ---- M4 写稿 Run ----

export interface ScriptRunStartBody {
  topic_id: number
  duration_sec: number
  structure_mode: 'user' | 'random'
  structure_type?: string | null
  refs_assimilation: number[]
  refs_contrast: number[]
  extra_brief: string
  claim?: string | null
  force_model_claim: boolean
}

export interface StructureInfo {
  type: string
  reason: string | null
  segments: { label: string; ratio: number; seconds: number }[]
  is_default: boolean
}

export interface TimingInfo {
  est_duration: number
  deviation: number
  ok: boolean
  rewrites: number
}

export interface ComplianceHit {
  source: 'model' | 'system'
  text: string
}

export interface ComplianceInfo {
  hits: ComplianceHit[]
  blocked: boolean
  rewritten: boolean
  metrics?: { overrun: number; formal: number; reuse: number }
}

export type EssayKey = 'a' | 'b'

export interface ScriptIndicator {
  sentence_overrun_rate: number
  formal_word_hits: number
  reuse_rate: number
  timing_ok: number
  deviation: number
  hits: ComplianceHit[]
}

export interface PromptCardRowT {
  seg: string
  first_prompt: string
  seconds: number
  cumulative: number
  breath: string
  emphasis: string
}

export interface ScriptArticleItem {
  id: number
  display_no: string
  version_no: number
  title: string
  structure_type: string
  structure_reason: string | null
  paragraphs: { label: string; text: string; seconds?: number }[]
  indicator: ScriptIndicator
  timing_ok: boolean
  prompt_card: PromptCardRowT[]
  status: 'draft' | 'adopted'
  word_count: number
  est_duration_sec: number
}

export interface RunArticlesResponse {
  claim: string | null
  items: ScriptArticleItem[]
}

// ---- M5 备选库与发布回流 ----

export interface RevisionOut {
  version_no: number
  word_count: number
  est_duration_sec: number
  indicator: ScriptIndicator
}

export interface ArticleRefItem {
  snapshot_id: number
  title: string
  captured_at: string
  run_id: number
  ref_state: 'same' | 'changed'
  source_url: string
  word_count: number
}

export interface SnapshotDetail {
  id: number
  article_id: number
  title: string
  content_copy: string
  word_count: number
  source_url: string
  run_id: number
  created_at: string
}

export interface TopicGeneratedArticle {
  id: number
  display_no: string
  version_no: number
  word_count: number
  est_duration_sec: number
  status: 'adopted' | 'published'
  updated_at: string
}
