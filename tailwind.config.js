/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  // 👇 核心修改：添加 safelist (安全列表)
  // 这会强制 Tailwind 生成所有角色的颜色，不管代码里是怎么拼接字符串的
  safelist: [
    {
      // 正则表达式匹配：
      // 1. 属性: bg(背景), text(文字), border(边框)
      // 2. 颜色: emerald, cyan, blue, slate, violet, amber, fuchsia (你用到的所有角色色系)
      // 3. 深度: 400, 500, 900 (代码中用到的主要深度)
      pattern: /(bg|text|border)-(emerald|cyan|blue|slate|violet|amber|fuchsia)-(400|500|900)/,
      
      // 确保鼠标悬停(hover)和输入框聚焦(focus)时的变色也能生效
      variants: ['hover', 'focus'], 
    }
  ],
  // 👆 修改结束
  theme: {
    extend: {},
  },
  plugins: [],
}