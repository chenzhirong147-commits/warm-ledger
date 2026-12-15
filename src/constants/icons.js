import {
  Utensils,
  ShoppingBag,
  Bus,
  Home,
  Shirt,
  Gamepad2,
  HeartPulse,
  BookOpen,
  Gift,
  Coffee,
  Car,
  Smartphone,
  PawPrint,
  Plane,
  Wallet,
  Briefcase,
  TrendingUp,
  Coins,
  Sparkles,
  MoreHorizontal,
  Apple,
  Building2,
  Dumbbell,
  Laptop,
  CreditCard,
  Baby,
  Music,
  Wrench
} from 'lucide-vue-next'

export const ICON_MAP = {
  utensils: Utensils,
  coffee: Coffee,
  apple: Apple,
  'shopping-bag': ShoppingBag,
  bus: Bus,
  car: Car,
  building: Building2,
  home: Home,
  smartphone: Smartphone,
  shirt: Shirt,
  gamepad: Gamepad2,
  dumbbell: Dumbbell,
  plane: Plane,
  'heart-pulse': HeartPulse,
  'book-open': BookOpen,
  laptop: Laptop,
  'paw-print': PawPrint,
  'credit-card': CreditCard,
  gift: Gift,
  baby: Baby,
  music: Music,
  wrench: Wrench,
  wallet: Wallet,
  briefcase: Briefcase,
  'trending-up': TrendingUp,
  coins: Coins,
  sparkles: Sparkles,
  more: MoreHorizontal
}

export const ICON_OPTIONS = Object.keys(ICON_MAP)

export const COLOR_PRESETS = [
  { color: '#D97757', bg: '#FCEEE8', label: '焦糖橘' },
  { color: '#C86D7C', bg: '#FAECEE', label: '豆沙粉' },
  { color: '#529471', bg: '#E9F5EE', label: '鼠尾草' },
  { color: '#5B84B1', bg: '#EBF2FA', label: '雾霾蓝' },
  { color: '#C7923E', bg: '#FBF3E2', label: '蜂蜜黄' },
  { color: '#8A6FB5', bg: '#F2EDF9', label: '香芋紫' },
  { color: '#4F9A94', bg: '#E7F5F4', label: '青瓷绿' },
  { color: '#9E7B66', bg: '#F3ECE7', label: '奶茶棕' }
]

export const DEFAULT_CATEGORIES = [
  // 支出分类（20 个常用日常分类）
  { id: 'exp_food', name: '餐饮美食', type: 'expense', icon: 'utensils', color: '#D97757', bg: '#FCEEE8', sortOrder: 1 },
  { id: 'exp_drink', name: '零食饮品', type: 'expense', icon: 'coffee', color: '#C7923E', bg: '#FBF3E2', sortOrder: 2 },
  { id: 'exp_fruit', name: '水果生鲜', type: 'expense', icon: 'apple', color: '#529471', bg: '#E9F5EE', sortOrder: 3 },
  { id: 'exp_shop', name: '日用百货', type: 'expense', icon: 'shopping-bag', color: '#C86D7C', bg: '#FAECEE', sortOrder: 4 },
  { id: 'exp_traffic', name: '交通出行', type: 'expense', icon: 'bus', color: '#5B84B1', bg: '#EBF2FA', sortOrder: 5 },
  { id: 'exp_car', name: '汽车加油', type: 'expense', icon: 'car', color: '#4F9A94', bg: '#E7F5F4', sortOrder: 6 },
  { id: 'exp_rent', name: '房租房贷', type: 'expense', icon: 'building', color: '#9E7B66', bg: '#F3ECE7', sortOrder: 7 },
  { id: 'exp_home', name: '居家水电', type: 'expense', icon: 'home', color: '#C7923E', bg: '#FBF3E2', sortOrder: 8 },
  { id: 'exp_phone', name: '通讯网费', type: 'expense', icon: 'smartphone', color: '#5B84B1', bg: '#EBF2FA', sortOrder: 9 },
  { id: 'exp_cloth', name: '服饰美妆', type: 'expense', icon: 'shirt', color: '#8A6FB5', bg: '#F2EDF9', sortOrder: 10 },
  { id: 'exp_fun', name: '休闲娱乐', type: 'expense', icon: 'gamepad', color: '#4F9A94', bg: '#E7F5F4', sortOrder: 11 },
  { id: 'exp_sport', name: '运动健身', type: 'expense', icon: 'dumbbell', color: '#529471', bg: '#E9F5EE', sortOrder: 12 },
  { id: 'exp_travel', name: '旅游度假', type: 'expense', icon: 'plane', color: '#5B84B1', bg: '#EBF2FA', sortOrder: 13 },
  { id: 'exp_health', name: '医疗健康', type: 'expense', icon: 'heart-pulse', color: '#D95D5D', bg: '#FDECEC', sortOrder: 14 },
  { id: 'exp_study', name: '学习提升', type: 'expense', icon: 'book-open', color: '#529471', bg: '#E9F5EE', sortOrder: 15 },
  { id: 'exp_digital', name: '电子数码', type: 'expense', icon: 'laptop', color: '#8A6FB5', bg: '#F2EDF9', sortOrder: 16 },
  { id: 'exp_pet', name: '宠物花销', type: 'expense', icon: 'paw-print', color: '#D97757', bg: '#FCEEE8', sortOrder: 17 },
  { id: 'exp_sub', name: '会员订阅', type: 'expense', icon: 'credit-card', color: '#C7923E', bg: '#FBF3E2', sortOrder: 18 },
  { id: 'exp_gift', name: '人情往来', type: 'expense', icon: 'gift', color: '#C86D7C', bg: '#FAECEE', sortOrder: 19 },
  { id: 'exp_other', name: '其他支出', type: 'expense', icon: 'more', color: '#8C7E72', bg: '#F2ECE4', sortOrder: 20 },

  // 收入分类
  { id: 'inc_salary', name: '工资薪金', type: 'income', icon: 'briefcase', color: '#529471', bg: '#E9F5EE', sortOrder: 1 },
  { id: 'inc_side', name: '兼职副业', type: 'income', icon: 'sparkles', color: '#C7923E', bg: '#FBF3E2', sortOrder: 2 },
  { id: 'inc_invest', name: '理财收益', type: 'income', icon: 'trending-up', color: '#5B84B1', bg: '#EBF2FA', sortOrder: 3 },
  { id: 'inc_redpacket', name: '红包转账', type: 'income', icon: 'gift', color: '#D97757', bg: '#FCEEE8', sortOrder: 4 },
  { id: 'inc_other', name: '其他收入', type: 'income', icon: 'coins', color: '#8C7E72', bg: '#F2ECE4', sortOrder: 5 }
]

export const DEFAULT_TEMPLATES = [
  { name: '早餐咖啡', type: 'expense', amount: 18, categoryId: 'exp_drink', note: '早安咖啡', sortOrder: 1 },
  { name: '工作日午餐', type: 'expense', amount: 28, categoryId: 'exp_food', note: '午餐简餐', sortOrder: 2 },
  { name: '地铁通勤', type: 'expense', amount: 6, categoryId: 'exp_traffic', note: '地铁往返', sortOrder: 3 }
]
