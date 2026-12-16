// 手账风月度/年度总结海报生成器（Canvas 2x 高清离屏渲染）
function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function fmtMoney(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * 绘制手账风总结海报
 * @param {object} report
 * @returns {string} PNG dataURL
 */
export function generateReportPoster(report) {
  const W = 720
  const H = 1180
  const dpr = 2
  const canvas = document.createElement('canvas')
  canvas.width = W * dpr
  canvas.height = H * dpr
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)

  // 1. 暖纸底色
  ctx.fillStyle = '#FAF6F0'
  ctx.fillRect(0, 0, W, H)

  // 2. 手账点阵纹理
  ctx.fillStyle = 'rgba(180, 156, 132, 0.22)'
  for (let x = 14; x < W; x += 18) {
    for (let y = 14; y < H; y += 18) {
      ctx.beginPath()
      ctx.arc(x, y, 1, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 3. 顶部暖陶土渐变主卡
  const grad = ctx.createLinearGradient(48, 48, 672, 300)
  grad.addColorStop(0, '#E99070')
  grad.addColorStop(1, '#CE6344')
  ctx.fillStyle = grad
  roundRect(ctx, 40, 44, 640, 258, 34)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  ctx.beginPath()
  ctx.arc(640, 88, 70, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255,253,249,0.88)'
  ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText(report.title || '暖账手账总结', 72, 100)

  ctx.fillStyle = '#FFFDF9'
  ctx.font = '600 20px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText(report.periodLabel || '', 72, 140)

  ctx.font = 'bold 64px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText(`¥${fmtMoney(report.expense)}`, 72, 222)

  ctx.font = 'normal 20px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillStyle = 'rgba(255,253,249,0.8)'
  ctx.fillText('本期总支出', 72, 258)

  ctx.textAlign = 'right'
  ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillStyle = '#FFFDF9'
  ctx.fillText(`收入 ¥${fmtMoney(report.income)}`, 648, 196)
  ctx.fillText(`结余 ¥${fmtMoney(report.balance)}`, 648, 232)
  ctx.textAlign = 'left'

  // 4. 数据卡片
  let y = 332
  const card = (top, height) => {
    ctx.fillStyle = '#FFFDF9'
    roundRect(ctx, 40, top, 640, height, 28)
    ctx.fill()
    ctx.strokeStyle = '#EFE5D8'
    ctx.lineWidth = 2
    roundRect(ctx, 40, top, 640, height, 28)
    ctx.stroke()
  }

  // 4.1 Top 3 分类条形
  card(y, 300)
  ctx.fillStyle = '#3D352E'
  ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('支出分类 Top 3', 72, y + 52)

  const tops = (report.topCategories || []).slice(0, 3)
  if (tops.length) {
    const maxAmt = Math.max(...tops.map((t) => t.amount || 1))
    tops.forEach((item, idx) => {
      const rowY = y + 96 + idx * 66
      ctx.fillStyle = item.color || '#D97757'
      ctx.beginPath()
      ctx.arc(82, rowY + 8, 8, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = '#3D352E'
      ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
      ctx.fillText(item.name, 102, rowY + 15)

      ctx.textAlign = 'right'
      ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
      ctx.fillText(`¥${fmtMoney(item.amount)}`, 648, rowY + 15)
      ctx.textAlign = 'left'

      const barW = 520
      ctx.fillStyle = '#F3ECE2'
      roundRect(ctx, 102, rowY + 28, barW, 14, 7)
      ctx.fill()
      ctx.fillStyle = item.color || '#D97757'
      roundRect(ctx, 102, rowY + 28, Math.max(14, (barW * (item.amount || 0)) / maxAmt), 14, 7)
      ctx.fill()
    })
  } else {
    ctx.fillStyle = '#9A8B7E'
    ctx.font = 'normal 22px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText('本期暂无支出记录', 72, y + 130)
  }

  // 4.2 最大单笔 + 记账统计
  y += 324
  card(y, 262)
  ctx.fillStyle = '#3D352E'
  ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('本期之最', 72, y + 52)

  const maxSingle = report.maxSingle
  ctx.fillStyle = '#8C7E72'
  ctx.font = 'normal 20px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('最大单笔消费', 72, y + 98)
  ctx.fillStyle = '#D95D5D'
  ctx.font = 'bold 36px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText(
    maxSingle ? `¥${fmtMoney(maxSingle.amount)}` : '—',
    72,
    y + 146
  )
  ctx.fillStyle = '#3D352E'
  ctx.font = 'normal 20px "PingFang SC","Microsoft YaHei",sans-serif'
  const maxDesc = maxSingle
    ? `${maxSingle.date || ''}${maxSingle.note ? ` · ${maxSingle.note}` : ''}`.trim()
    : '暂无'
  ctx.fillText(maxDesc.slice(0, 26), 72, y + 184)

  // 右侧两枚统计小徽章
  const badge = (bx, label, value) => {
    ctx.fillStyle = '#FAF5EE'
    roundRect(ctx, bx, y + 72, 174, 154, 22)
    ctx.fill()
    ctx.fillStyle = '#8C7E72'
    ctx.font = 'normal 18px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText(label, bx + 20, y + 110)
    ctx.fillStyle = '#D97757'
    ctx.font = 'bold 38px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText(value, bx + 20, y + 168)
  }
  badge(410, '记账笔数', String(report.count || 0))
  badge(410 + 174 + 16, '连续记账', `${report.streakDays || 0}天`)

  // 5. 底部落款
  const footY = y + 262 + 70
  ctx.fillStyle = '#D97757'
  ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('暖账 · 温暖手账记账本', 48, footY)
  ctx.fillStyle = '#9A8B7E'
  ctx.font = 'normal 20px "PingFang SC","Microsoft YaHei",sans-serif'
  const now = new Date()
  ctx.fillText(
    `生成于 ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} · 本地数据不上传`,
    48,
    footY + 38
  )

  return canvas.toDataURL('image/png')
}