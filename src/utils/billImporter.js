/**
 * 纯前端本地账单解析引擎（零上传）
 * 支持：微信支付账单（CSV/XLSX）、支付宝账单（CSV/XLSX，自动兼容 GB18030/GBK）、暖账/通用 CSV/XLSX
 */

const SOURCE_LABELS = {
  wechat: '微信账单',
  alipay: '支付宝账单',
  generic: '通用账单'
}

// 关键词 -> 默认内置分类 ID（支出）
const EXPENSE_RULES = [
  { id: 'exp_drink', keywords: ['咖啡', '瑞幸', '星巴克', '库迪', 'manner', '茶颜', '霸王茶姬', '喜茶', '奈雪', '蜜雪', '一点点', '古茗', '沪上阿姨', '奶茶', '饮品', '零食', '甜品', '蛋糕', '面包', '烘焙'] },
  { id: 'exp_food', keywords: ['餐饮', '美食', '美团外卖', '饿了么', '麦当劳', '肯德基', '汉堡', '必胜客', '火锅', '烧烤', '食堂', '餐厅', '饭店', '面馆', '早餐', '午餐', '晚餐', '快餐', '小吃', '外卖', '沙县', '兰州拉面', '海底捞', '瑞幸美食'] },
  { id: 'exp_fruit', keywords: ['水果', '生鲜', '盒马', '叮咚买菜', '朴朴', '百果园', '鲜丰', '菜市场', '买菜', '蔬菜', '肉禽'] },
  { id: 'exp_car', keywords: ['加油', '中石油', '中石化', '壳牌', '充电桩', '特来电', '星星充电', '停车', '高速', 'etc', '洗车', '保养', '违章', '4s店'] },
  { id: 'exp_traffic', keywords: ['交通', '出行', '地铁', '公交', '滴滴', '高德打车', '花小猪', '曹操出行', 't3出行', '打车', '出租车', '共享单车', '哈啰', '青桔', '铁路', '12306', '高铁', '火车', '航旅', '航空', '机票'] },
  { id: 'exp_rent', keywords: ['房租', '房贷', '租金', '自如', '链家', '贝壳', '公寓', '按揭'] },
  { id: 'exp_home', keywords: ['水电', '电费', '水费', '燃气', '煤气', '物业', '暖气', '家居', '宜家', '家电', '居家', '保洁', '维修'] },
  { id: 'exp_phone', keywords: ['话费', '通讯', '流量', '宽带', '中国移动', '中国联通', '中国电信', '网费'] },
  { id: 'exp_cloth', keywords: ['服饰', '服装', '美妆', '护肤', '化妆品', '优衣库', 'zara', '耐克', '阿迪', '鞋', '包', '理发', '美发', '美容', '丝芙兰'] },
  { id: 'exp_sport', keywords: ['运动', '健身', '瑜伽', '游泳', '羽毛球', '篮球', 'keep', '迪卡侬', '球馆'] },
  { id: 'exp_travel', keywords: ['旅游', '酒店', '民宿', '携程', '去哪儿', '飞猪', '同程', '景点', '门票', '度假', '亚朵', '汉庭', '全季'] },
  { id: 'exp_health', keywords: ['医疗', '医院', '药房', '药店', '大药房', '体检', '挂号', '诊所', '牙科', '口腔', '保健'] },
  { id: 'exp_study', keywords: ['学习', '教育', '书店', '图书', '当当', '得到', '极客时间', '课程', '培训', '考试', '文具'] },
  { id: 'exp_digital', keywords: ['数码', '电子', 'apple', '华为', '小米之家', '电脑', '手机', '耳机', '键盘', '显示器'] },
  { id: 'exp_pet', keywords: ['宠物', '猫粮', '狗粮', '猫砂', '宠物医院', '绝育', '驱虫'] },
  { id: 'exp_sub', keywords: ['会员', '订阅', 'app store', 'icloud', '腾讯视频', '爱奇艺', '优酷', 'bilibili', 'b站', '网易云', 'qq音乐', '百度网盘', 'wps', '夸克', 'chatgpt', 'netflix', 'spotify'] },
  { id: 'exp_fun', keywords: ['娱乐', '电影', '猫眼', '淘票票', '游戏', 'steam', '腾讯游戏', '网易游戏', 'ktv', '剧本杀', '密室', '演出', '演唱会'] },
  { id: 'exp_gift', keywords: ['人情', '红包', '礼金', '份子', '送礼', '鲜花', '转账给'] },
  { id: 'exp_shop', keywords: ['超市', '便利店', '7-eleven', '全家', '罗森', '山姆', '永辉', '大润发', '沃尔玛', '屈臣氏', '名创优品', '淘宝', '天猫', '京东', '拼多多', '抖音电商', '日用', '百货', '购物'] }
]

// 关键词 -> 默认内置分类 ID（收入）
const INCOME_RULES = [
  { id: 'inc_salary', keywords: ['工资', '薪资', '代发', '奖金', '年终奖', '绩效', '报销'] },
  { id: 'inc_invest', keywords: ['理财', '基金', '股票', '利息', '分红', '余额宝', '零钱通', '收益'] },
  { id: 'inc_redpacket', keywords: ['红包', '转账', '收款', '群收款'] },
  { id: 'inc_side', keywords: ['兼职', '副业', '稿费', '外包', '闲鱼', '二手', '退款'] }
]

/**
 * 智能解码文本文件（自动兼容 UTF-8 与支付宝常见的 GB18030/GBK 编码）
 */
function decodeTextBuffer(buffer) {
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(buffer)
  const hasReplacement = utf8Text.includes('\uFFFD')
  const hasChineseHeader = /交易时间|收\/支|金额|日期|收支类型/.test(utf8Text)

  if (!hasReplacement && hasChineseHeader) {
    return utf8Text.replace(/^\uFEFF/, '')
  }

  try {
    const gbText = new TextDecoder('gb18030', { fatal: false }).decode(buffer)
    if (/交易时间|收\/支|金额|日期|收支类型/.test(gbText) || hasReplacement) {
      return gbText.replace(/^\uFEFF/, '')
    }
  } catch {
    // 浏览器不支持 gb18030 时回退 UTF-8
  }

  return utf8Text.replace(/^\uFEFF/, '')
}

/**
 * RFC-4180 兼容 CSV 解析器
 */
function parseCsvToRows(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field.trim())
    if (row.some((cell) => cell !== '')) rows.push(row)
  }
  return rows
}

/**
 * 将 Date / Excel 序列号 / 字符串统一解析为 YYYY-MM-DD
 */
function normalizeDate(raw) {
  if (raw == null || raw === '') return ''
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear()
    const m = String(raw.getMonth() + 1).padStart(2, '0')
    const d = String(raw.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  // Excel 数值序列日期（如 46006.52）
  if (typeof raw === 'number' && raw > 25000 && raw < 70000) {
    const utcDays = Math.floor(raw - 25569)
    const d = new Date(utcDays * 86400000)
    if (!Number.isNaN(d.getTime())) {
      const y = d.getUTCFullYear()
      const m = String(d.getUTCMonth() + 1).padStart(2, '0')
      const day = String(d.getUTCDate()).padStart(2, '0')
      return `${y}-${m}-${day}`
    }
  }

  const str = String(raw).trim().replace(/^'/, '')
  const match = str.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
  if (!match) return ''
  const [, y, m, d] = match
  const mm = String(Number(m)).padStart(2, '0')
  const dd = String(Number(d)).padStart(2, '0')
  return `${y}-${mm}-${dd}`
}

function normalizeAmount(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(Math.abs(raw) * 100) / 100 : 0
  }
  const cleaned = String(raw ?? '')
    .replace(/[¥￥,\s元+]/g, '')
    .replace(/^-/, '')
    .trim()
  const num = parseFloat(cleaned)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.round(num * 100) / 100
}

function normalizeText(str) {
  return String(str ?? '')
    .replace(/^'/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

/**
 * 从原始单元格提取精确到秒的交易时间 HH:mm:ss
 * 兼容：字符串（2026-12-15 08:15:32）、Date 对象、Excel 序列号小数部分（导出供烟雾测试）
 */
export function extractTimePart(raw) {
  if (raw == null || raw === '') return ''
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${pad2(raw.getHours())}:${pad2(raw.getMinutes())}:${pad2(raw.getSeconds())}`
  }
  if (typeof raw === 'number' && raw > 25000 && raw < 70000) {
    const frac = raw - Math.floor(raw)
    if (frac <= 0) return ''
    const totalSec = Math.round(frac * 86400) % 86400
    const h = Math.floor(totalSec / 3600)
    const m = Math.floor((totalSec % 3600) / 60)
    const s = totalSec % 60
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`
  }
  const match = String(raw).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (match) {
    return `${pad2(match[1])}:${pad2(match[2])}:${pad2(Number(match[3] || 0))}`
  }
  return ''
}

function buildFingerprint(date, type, amount, note) {
  const normNote = normalizeText(note).toLowerCase().slice(0, 30)
  return `${date}|${type}|${Number(amount).toFixed(2)}|${normNote}`
}

/**
 * 创建导入去重判定器（导出供烟雾测试）
 * 一级：交易单号 externalId 精确匹配（100% 确定重复）
 * 二级：指纹频次抵消 —— 本地已有 N 笔同指纹仅抵消 N 笔，第 N+1 笔起视为新账单
 *（不再用 Set 误杀同一文件内同日同额的真实多笔消费）
 */
export function createImportDedupeState(existingTransactions) {
  const existingExternalIds = new Set(
    (existingTransactions || []).map((tx) => tx.externalId).filter(Boolean)
  )
  const existingTimeFpMap = new Map() // date|type|amount|note|txTime（双方均有精确时间时优先匹配）
  const existingNoTimeBaseMap = new Map() // 本地无精确时间的同指纹账单（供带时间的导入行抵消）
  const existingAnyBaseMap = new Map() // 全量同指纹计数（供无时间的导入行抵消）
  for (const tx of existingTransactions || []) {
    const baseFp = buildFingerprint(tx.date, tx.type, tx.amount, tx.note)
    existingAnyBaseMap.set(baseFp, (existingAnyBaseMap.get(baseFp) || 0) + 1)
    if (tx.txTime) {
      const timeFp = `${baseFp}|${tx.txTime}`
      existingTimeFpMap.set(timeFp, (existingTimeFpMap.get(timeFp) || 0) + 1)
    } else {
      existingNoTimeBaseMap.set(baseFp, (existingNoTimeBaseMap.get(baseFp) || 0) + 1)
    }
  }
  const batchExternalIds = new Set()

  return {
    /** 判定一行是否重复并完成频次抵消，返回 'order_id' | 'similar' | '' */
    judge({ date, type, amount, note, externalId, txTime }) {
      let duplicateReason = ''
      if (externalId && (existingExternalIds.has(externalId) || batchExternalIds.has(externalId))) {
        duplicateReason = 'order_id'
      } else if (txTime) {
        // 带精确时间：优先精确时间匹配，其次仅与本地「无时间」记录模糊抵消；
        // 本地记录时间不匹配时不再误判疑似重复
        const baseFp = buildFingerprint(date, type, amount, note)
        const timeFp = `${baseFp}|${txTime}`
        if ((existingTimeFpMap.get(timeFp) || 0) > 0) {
          existingTimeFpMap.set(timeFp, existingTimeFpMap.get(timeFp) - 1)
          duplicateReason = 'similar'
        } else if ((existingNoTimeBaseMap.get(baseFp) || 0) > 0) {
          existingNoTimeBaseMap.set(baseFp, existingNoTimeBaseMap.get(baseFp) - 1)
          duplicateReason = 'similar'
        }
      } else {
        // 无精确时间：与本地任意同指纹记录频次抵消
        const baseFp = buildFingerprint(date, type, amount, note)
        if ((existingAnyBaseMap.get(baseFp) || 0) > 0) {
          existingAnyBaseMap.set(baseFp, existingAnyBaseMap.get(baseFp) - 1)
          duplicateReason = 'similar'
        }
      }
      if (externalId) batchExternalIds.add(externalId)
      return duplicateReason
    }
  }
}

function matchCategory(type, rawCategory, textToSearch, categories) {
  const sameType = categories.filter((c) => c.type === type)
  const fallbackId =
    sameType.find((c) => c.id === (type === 'expense' ? 'exp_other' : 'inc_other'))?.id ||
    sameType[0]?.id ||
    ''

  const catHint = normalizeText(rawCategory).toLowerCase()
  const hay = `${catHint} ${normalizeText(textToSearch).toLowerCase()}`

  // 1. 精确或包含匹配用户现有分类名（包含自定义分类）
  if (catHint) {
    const exact = sameType.find((c) => c.name.toLowerCase() === catHint)
    if (exact) return exact.id
    const partial = sameType.find(
      (c) => catHint.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(catHint)
    )
    if (partial) return partial.id
  }

  // 2. 关键词规则匹配
  const rules = type === 'expense' ? EXPENSE_RULES : INCOME_RULES
  for (const rule of rules) {
    if (rule.keywords.some((kw) => hay.includes(kw))) {
      const target = sameType.find((c) => c.id === rule.id)
      if (target) return target.id
    }
  }

  return fallbackId
}

/**
 * 探测表头行与来源格式（wechat / alipay / generic）
 */
function detectHeader(rows) {
  const maxScan = Math.min(rows.length, 35)
  for (let i = 0; i < maxScan; i++) {
    const cells = rows[i].map((c) => normalizeText(c))
    const joined = cells.join('|')

    // 微信账单特征
    if (cells.includes('交易时间') && cells.includes('交易类型') && (joined.includes('金额') || joined.includes('收/支'))) {
      return { source: 'wechat', headerIndex: i, headers: cells }
    }

    // 支付宝账单特征
    if (cells.includes('交易时间') && (cells.includes('交易分类') || cells.includes('商品说明') || cells.includes('收/支'))) {
      return { source: 'alipay', headerIndex: i, headers: cells }
    }

    // 通用 / 暖账 CSV 特征
    const hasDateCol = cells.some((c) => /^(日期|时间|交易时间|记账日期|date)$/i.test(c))
    const hasAmountCol = cells.some((c) => /金额|amount/i.test(c))
    if (hasDateCol && hasAmountCol) {
      return { source: 'generic', headerIndex: i, headers: cells }
    }
  }
  return null
}

function findCol(headers, patterns) {
  for (const p of patterns) {
    const idx = headers.findIndex((h) => p.test(h))
    if (idx !== -1) return idx
  }
  return -1
}

/**
 * 主入口：解析上传的账单文件（.csv / .xlsx / .xls）
 */
export async function parseBillFile(file, existingTransactions, categories) {
  const lowerName = (file.name || '').toLowerCase()
  let rows = []

  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const XLSX = await import('xlsx')
    const buffer = await file.arrayBuffer()
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
    const firstSheetName = workbook.SheetNames[0]
    if (!firstSheetName) throw new Error('Excel 文件中没有可读取的工作表')
    const sheet = workbook.Sheets[firstSheetName]
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  } else if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    const buffer = await file.arrayBuffer()
    const text = decodeTextBuffer(buffer)
    rows = parseCsvToRows(text)
  } else {
    throw new Error('仅支持 .csv、.xlsx 或 .xls 格式的账单文件')
  }

  if (!rows.length) {
    throw new Error('文件内容为空，无法解析')
  }

  const detected = detectHeader(rows)
  if (!detected) {
    throw new Error('未识别到标准账单表头（需包含“交易时间/日期”与“金额”列）')
  }

  const { source, headerIndex, headers } = detected

  const colDate = findCol(headers, [/^交易时间$/, /^日期$/, /^记账日期$/, /^时间$/, /^date$/i])
  const colType = findCol(headers, [/^收\/支$/, /^收支类型$/, /^收支$/, /^类型$/, /^type$/i])
  const colAmount = findCol(headers, [/^金额\(元\)$/, /^金额$/, /金额/, /^amount$/i])
  const colCategory = findCol(headers, [/^交易分类$/, /^分类$/, /^类别$/, /^交易类型$/, /^category$/i])
  const colCounterparty = findCol(headers, [/^交易对方$/, /^商户$/, /^对方$/])
  const colProduct = findCol(headers, [/^商品说明$/, /^商品$/, /^摘要$/])
  const colNote = findCol(headers, [/^备注$/, /^说明$/, /^note$/i])
  const colStatus = findCol(headers, [/^当前状态$/, /^交易状态$/, /^状态$/])
  const colExternalId = findCol(headers, [
    /^交易单号$/,
    /^交易订单号$/,
    /^商户订单号$/,
    /^商户单号$/,
    /^订单号$/,
    /^流水号$/
  ])

  if (colDate === -1 || colAmount === -1) {
    throw new Error('表头缺少必需的“日期”或“金额”列')
  }

  // ===== 两级精准去重判定器（同文件内同日同额的真实多笔不再被误杀） =====
  const dedupe = createImportDedupeState(existingTransactions)

  const items = []
  let skippedNonCashflow = 0
  let skippedInvalid = 0

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const r = rows[i]
    if (!Array.isArray(r) || r.every((c) => normalizeText(c) === '')) continue

    const date = normalizeDate(r[colDate])
    const amount = normalizeAmount(r[colAmount])
    if (!date || amount <= 0) {
      skippedInvalid++
      continue
    }

    // 过滤退款/关闭的无效记录
    const status = colStatus !== -1 ? normalizeText(r[colStatus]) : ''
    if (/交易关闭|已全额退款|退款成功|对方已退还/.test(status)) {
      skippedNonCashflow++
      continue
    }

    // 判定收支类型
    const rawType = colType !== -1 ? normalizeText(r[colType]) : ''
    let type = ''
    if (/^支出|expense|-$/i.test(rawType)) {
      type = 'expense'
    } else if (/^收入|income|\+$/i.test(rawType)) {
      type = 'income'
    } else if (/不计收支|中性交易|^\/$/.test(rawType)) {
      skippedNonCashflow++
      continue
    } else if (colType === -1) {
      // 无收支列时根据金额正负判定
      const rawAmtStr = String(r[colAmount] ?? '').trim()
      type = rawAmtStr.startsWith('+') ? 'income' : 'expense'
    } else {
      skippedNonCashflow++
      continue
    }

    const rawCat = colCategory !== -1 ? normalizeText(r[colCategory]) : ''
    const counterparty = colCounterparty !== -1 ? normalizeText(r[colCounterparty]) : ''
    const product = colProduct !== -1 ? normalizeText(r[colProduct]) : ''
    const noteCell = colNote !== -1 ? normalizeText(r[colNote]) : ''

    // 拼接简洁有意义的备注（避免微信默认的 "/" 占位符）
    const cleanPieces = [counterparty, product, noteCell].filter(
      (s) => s && s !== '/' && s !== '-' && s !== '无'
    )
    const dedupPieces = []
    for (const p of cleanPieces) {
      if (!dedupPieces.some((x) => x.includes(p))) dedupPieces.push(p)
    }
    const note = dedupPieces.join(' · ').slice(0, 50)

    const categoryId = matchCategory(type, rawCat, `${counterparty} ${product} ${noteCell}`, categories)

    // 提取交易单号与精确交易时间，判定重复等级
    const externalId = colExternalId !== -1 ? normalizeText(r[colExternalId]) : ''
    const txTime = extractTimePart(r[colDate])
    const duplicateReason = dedupe.judge({ date, type, amount, note, externalId, txTime })

    items.push({
      uid: `imp_${i}`,
      date,
      type,
      amount,
      categoryId,
      note,
      externalId,
      txTime,
      rawCategory: rawCat,
      duplicateReason,
      isDuplicate: Boolean(duplicateReason),
      selected: !duplicateReason
    })
  }

  return {
    source,
    sourceLabel: SOURCE_LABELS[source] || '通用账单',
    fileName: file.name,
    items,
    skippedNonCashflow,
    skippedInvalid
  }
}
