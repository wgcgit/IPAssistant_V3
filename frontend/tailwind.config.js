/** 设计令牌与 Stitch 设计系统「ScriptDesk Admin」对齐（见 .stitch/designs/ 与文档《页面详细描述》第 1 节）。 */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // 语义色（文档《页面详细描述》§1 色彩语义表）
        primary: '#4F46E5',
        success: '#16A34A',
        danger: '#DC2626',
        blocked: '#EA580C',
        unpub: '#F59E0B',
        manual: '#7C3AED',
        lowconf: '#6B7280',
        // 中性色
        bg: '#F7F8FA',
        surface: '#FFFFFF',
        ink: '#111827',
        sub: '#6B7280',
        line: '#E5E7EB',
        snapshot: '#FAFAFA',
      },
      borderRadius: {
        DEFAULT: '8px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,.06)',
      },
      fontFamily: {
        sans: [
          '"PingFang SC"',
          '"Microsoft YaHei"',
          '"Source Han Sans"',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
}
