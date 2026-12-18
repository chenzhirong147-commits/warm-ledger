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

/** 按最大像素宽度截断文本，避免超长文字溢出或遮挡邻近列 */
function fitText(ctx, text, maxWidth) {
  const raw = String(text || '')
  if (!raw || ctx.measureText(raw).width <= maxWidth) return raw
  let end = raw.length
  while (end > 1 && ctx.measureText(`${raw.slice(0, end)}…`).width > maxWidth) {
    end--
  }
  return `${raw.slice(0, end)}…`
}

/** 在最大宽度约束内自动收敛字号，确保大金额/大数字不重叠不截断 */
function fitFontSize(ctx, text, maxWidth, startSize, minSize, weight = 'bold') {
  let size = startSize
  while (size > minSize) {
    ctx.font = `${weight} ${size}px "PingFang SC","Microsoft YaHei",sans-serif`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 2
  }
  ctx.font = `${weight} ${size}px "PingFang SC","Microsoft YaHei",sans-serif`
}

/**
 * 绘制手账风总结海报
 * @param {object} report
 * @returns {string} PNG dataURL
 */
export function generateReportPoster(report) {
  const W = 720
  const H = 1150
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

  // 3. 顶部暖陶土渐变主卡（左右安全内边距 72..648）
  const grad = ctx.createLinearGradient(40, 44, 680, 304)
  grad.addColorStop(0, '#E99070')
  grad.addColorStop(1, '#CE6344')
  ctx.fillStyle = grad
  roundRect(ctx, 40, 44, 640, 260, 34)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  ctx.beginPath()
  ctx.arc(636, 92, 68, 0, Math.PI * 2)
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(255,253,249,0.9)'
  ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText(fitText(ctx, report.title || '暖账手账总结', 560), 72, 98)

  ctx.fillStyle = 'rgba(255,253,249,0.82)'
  ctx.font = '600 19px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText(fitText(ctx, report.periodLabel || '', 560), 72, 132)

  // 金额自适应字号，与右侧「收入 / 结余」严格留白不碰撞
  const expenseText = `¥${fmtMoney(report.expense)}`
  ctx.fillStyle = '#FFFDF9'
  fitFontSize(ctx, expenseText, 336, 56, 34, 'bold')
  ctx.fillText(expenseText, 72, 214)

  ctx.font = 'normal 19px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillStyle = 'rgba(255,253,249,0.84)'
  ctx.fillText('本期总支出', 72, 254)

  const incomeText = `收入 ¥${fmtMoney(report.income)}`
  const balanceText = `结余 ¥${fmtMoney(report.balance)}`
  ctx.textAlign = 'right'
  ctx.fillStyle = '#FFFDF9'
  fitFontSize(ctx, incomeText, 224, 21, 16, '600')
  ctx.fillText(incomeText, 648, 194)
  fitFontSize(ctx, balanceText, 224, 21, 16, '600')
  ctx.fillText(balanceText, 648, 232)
  ctx.textAlign = 'left'

  // 4. 数据卡片工具
  const card = (top, height) => {
    ctx.fillStyle = '#FFFDF9'
    roundRect(ctx, 40, top, 640, height, 28)
    ctx.fill()
    ctx.strokeStyle = '#EFE5D8'
    ctx.lineWidth = 2
    roundRect(ctx, 40, top, 640, height, 28)
    ctx.stroke()
  }

  // 4.1 支出分类 Top 3
  let y = 328
  card(y, 296)
  ctx.fillStyle = '#3D352E'
  ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('支出分类 Top 3', 72, y + 50)

  const tops = (report.topCategories || []).slice(0, 3)
  if (tops.length) {
    const maxAmt = Math.max(...tops.map((t) => t.amount || 1))
    tops.forEach((item, idx) => {
      const rowY = y + 94 + idx * 66
      ctx.fillStyle = item.color || '#D97757'
      ctx.beginPath()
      ctx.arc(82, rowY + 8, 8, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = '#3D352E'
      ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
      ctx.fillText(fitText(ctx, item.name, 330), 102, rowY + 15)

      ctx.textAlign = 'right'
      ctx.font = '600 22px "PingFang SC","Microsoft YaHei",sans-serif'
      ctx.fillText(`¥${fmtMoney(item.amount)}`, 648, rowY + 15)
      ctx.textAlign = 'left'

      const barW = 546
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

  // 4.2 本期之最 + 记账统计（双层全宽布局，徽章严格落在 x=72..648 内）
  y += 320
  card(y, 336)
  ctx.fillStyle = '#3D352E'
  ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('本期之最', 72, y + 50)

  const maxSingle = report.maxSingle
  ctx.fillStyle = '#8C7E72'
  ctx.font = 'normal 19px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('最大单笔消费', 72, y + 92)

  const maxAmtText = maxSingle ? `¥${fmtMoney(maxSingle.amount)}` : '—'
  ctx.fillStyle = '#D95D5D'
  fitFontSize(ctx, maxAmtText, 576, 36, 26, 'bold')
  ctx.fillText(maxAmtText, 72, y + 138)

  ctx.fillStyle = '#6B5D52'
  ctx.font = 'normal 20px "PingFang SC","Microsoft YaHei",sans-serif'
  const maxDesc = maxSingle
    ? `${maxSingle.date || ''}${maxSingle.note ? ` · ${maxSingle.note}` : ''}`.trim()
    : '本期暂无支出记录'
  ctx.fillText(fitText(ctx, maxDesc, 576), 72, y + 170)

  // 底部两枚等宽统计徽章：72..350 与 370..648（对称 278px 宽，绝不越界）
  const badge = (bx, label, value) => {
    const bw = 278
    const by = y + 196
    const bh = 112
    ctx.fillStyle = '#FAF5EE'
    roundRect(ctx, bx, by, bw, bh, 22)
    ctx.fill()
    ctx.strokeStyle = '#EFE5D8'
    ctx.lineWidth = 1.5
    roundRect(ctx, bx, by, bw, bh, 22)
    ctx.stroke()

    ctx.fillStyle = '#8C7E72'
    ctx.font = 'normal 18px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText(label, bx + 22, by + 38)

    ctx.fillStyle = '#D97757'
    fitFontSize(ctx, value, bw - 44, 36, 24, 'bold')
    ctx.fillText(value, bx + 22, by + 88)
  }
  badge(72, '记账笔数', `${report.count || 0} 笔`)
  badge(370, report.streakLabel || '连续记账', `${report.streakDays || 0} 天`)

  // 5. 底部落款
  const footY = y + 336 + 58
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
