import type { AvatarId, Band, ObjectiveDef, SubjectId, SubjectMeta, TemplateDef } from "./types";

export const APP_VERSION = "1.0.0";
export const CONTENT_VERSION = "2026.12.0";
export const DB_NAME = "xingya";
export const DB_VERSION = 1;
export const MAX_PROFILES = 4;

export const BAND_LABELS: Record<Band, string> = {
  "1-2": "1–2 年级",
  "3-4": "3–4 年级",
  "5-6": "5–6 年级",
};

export const BAND_DESCRIPTIONS: Record<Band, string> = {
  "1-2": "语音与图示为主，短回合，慢慢来",
  "3-4": "多一步操作，开始比较和推理",
  "5-6": "更完整的规则，可以挑战迁移任务",
};

export const SUBJECTS: Record<SubjectId, SubjectMeta> = {
  chinese: {
    id: "chinese",
    name: "语文",
    zoneName: "字林书院",
    badge: "文",
    tagline: "识字 · 古诗 · 成语",
    color: "#E8795A",
    colorDeep: "#C25B43",
    colorSoft: "#FBE7DF",
  },
  math: {
    id: "math",
    name: "数学",
    zoneName: "齿轮工坊",
    badge: "数",
    tagline: "数感 · 分数 · 图形",
    color: "#E8B04A",
    colorDeep: "#B47E1E",
    colorSoft: "#FBF1D9",
  },
  english: {
    id: "english",
    name: "英语",
    zoneName: "回声码头",
    badge: "英",
    tagline: "听辨 · 拼写 · 问路",
    color: "#4F97C4",
    colorDeep: "#2F709E",
    colorSoft: "#E1EFF8",
  },
  science: {
    id: "science",
    name: "科学",
    zoneName: "万象实验室",
    badge: "科",
    tagline: "光影 · 电路 · 生态",
    color: "#5BA875",
    colorDeep: "#397A53",
    colorSoft: "#E2F1E6",
  },
};

export const SUBJECT_ORDER: SubjectId[] = ["chinese", "math", "english", "science"];

export interface AvatarDef {
  id: AvatarId;
  emoji: string;
  label: string;
  color: string;
  soft: string;
  /** Public portrait rendered from the same Blender model used in the world. */
  portrait: string;
  /** Square face thumbnail used in the HUD and profile lists. */
  face: string;
  tagline: string;
  trait: string;
}

/** Order is also the order of the onboarding / switch-character cards. */
export const AVATARS: AvatarDef[] = [
  {
    id: "fox",
    emoji: "🦊",
    label: "小狐狸",
    color: "#EE8B5E",
    soft: "#FBE3D4",
    portrait: "characters/fox.png",
    face: "characters/fox-face.png",
    tagline: "机灵、勇敢的动物探险队小队长",
    trait: "大尾巴和小背包",
  },
  {
    id: "explorer",
    emoji: "🧭",
    label: "小探险家",
    color: "#E8795A",
    soft: "#FBE7DF",
    portrait: "characters/explorer.png",
    face: "characters/explorer-face.png",
    tagline: "温暖、好奇，背上行囊就出发",
    trait: "软草帽和铺盖卷",
  },
  {
    id: "sprout",
    emoji: "🌱",
    label: "星芽小岛灵",
    color: "#5BA875",
    soft: "#E2F1E6",
    portrait: "characters/sprout.png",
    face: "characters/sprout-face.png",
    tagline: "从星芽树里诞生的植物小精灵",
    trait: "头顶星芽和叶斗篷",
  },
  {
    id: "story",
    emoji: "📖",
    label: "绘本少年",
    color: "#4F97C4",
    soft: "#E1EFF8",
    portrait: "characters/story.png",
    face: "characters/story-face.png",
    tagline: "安静温柔，喜欢观察的小岛少年",
    trait: "帆布帽和长围巾",
  },
];

/** Profiles created before the Blender characters keep their learning data. */
const LEGACY_AVATAR_MAP: Record<string, AvatarId> = {
  fox: "fox",
  panda: "explorer",
  rabbit: "sprout",
  tiger: "story",
};

export function normalizeAvatarId(value: unknown): AvatarId {
  if (typeof value === "string") {
    if (AVATARS.some((a) => a.id === value)) return value as AvatarId;
    if (value in LEGACY_AVATAR_MAP) return LEGACY_AVATAR_MAP[value];
  }
  return AVATARS[0].id;
}

export function avatarById(value: unknown): AvatarDef {
  const id = normalizeAvatarId(value);
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}

/** Relative URL works both at `/` and under a GitHub Pages sub-path. */
export function avatarPortraitUrl(avatar: AvatarDef): string {
  return `./${avatar.portrait}`;
}

export function avatarFaceUrl(avatar: AvatarDef): string {
  return `./${avatar.face}`;
}

export const OBJECTIVES: Record<string, ObjectiveDef> = {
  "chn.g12.radical": {
    id: "chn.g12.radical",
    subject: "chinese",
    band: "1-2",
    title: "形旁表意与拼字",
    statement: "能根据字义选择正确偏旁，拼出“青/包”字族汉字，并说出形旁提示字义的作用。",
  },
  "chn.g34.poem": {
    id: "chn.g34.poem",
    subject: "chinese",
    band: "3-4",
    title: "古诗顺序与意象",
    statement: "能按顺序排列古诗诗句，并借助主要意象理解诗意。",
  },
  "chn.g56.idiom": {
    id: "chn.g56.idiom",
    subject: "chinese",
    band: "5-6",
    title: "成语与语境",
    statement: "能结合具体语境选择恰当的成语，并说明理由。",
  },
  "math.g12.numberbonds": {
    id: "math.g12.numberbonds",
    subject: "math",
    band: "1-2",
    title: "数的分合与装箱",
    statement: "理解 20 以内数的分与合，能按数量装箱并解决简单加减问题。",
  },
  "math.g34.fraction.intro": {
    id: "math.g34.fraction.intro",
    subject: "math",
    band: "3-4",
    title: "分数披萨",
    statement: "结合图形初步认识分数与分数单位，能按分母平均分、取相应份数，并比较、计算同分母分数。",
  },
  "math.g56.volume": {
    id: "math.g56.volume",
    subject: "math",
    band: "5-6",
    title: "体积与表面积",
    statement: "理解长方体体积与表面积，能按长、宽、高搭建立体图形，并计算其表面积。",
  },
  "eng.g12.listen": {
    id: "eng.g12.listen",
    subject: "english",
    band: "1-2",
    title: "听音辨词",
    statement: "能听辨单词首音与基础词汇，听懂简单英语指令并作出选择。",
  },
  "eng.g34.spelling": {
    id: "eng.g34.spelling",
    subject: "english",
    band: "3-4",
    title: "单词拼写",
    statement: "能根据词义正确拼写常见英语单词，并感知字母与发音的联系。",
  },
  "eng.g56.directions": {
    id: "eng.g56.directions",
    subject: "english",
    band: "5-6",
    title: "问路与指路",
    statement: "能在问路情境中礼貌提问，听懂路线并使用方向功能句指路。",
  },
  "sci.g12.shadow": {
    id: "sci.g12.shadow",
    subject: "science",
    band: "1-2",
    title: "光影变化",
    statement: "能通过观察发现影子大小、位置与光源位置的关系。",
  },
  "sci.g34.circuit": {
    id: "sci.g34.circuit",
    subject: "science",
    band: "3-4",
    title: "电路与导体",
    statement: "认识简单电路的闭合回路与开关，区分导体和绝缘体，能先定位再修复断路故障。",
  },
  "sci.g56.foodweb": {
    id: "sci.g56.foodweb",
    subject: "science",
    band: "5-6",
    title: "食物网与生态",
    statement: "能建立食物链与食物网，并解释生态平衡与人类活动的影响。",
  },
};

export const TEMPLATES: TemplateDef[] = [
  {
    id: "c01",
    subject: "chinese",
    zone: "chinese",
    stationIndex: 0,
    title: "汉字积木坊",
    place: "字匠铺",
    summary: "把散落的偏旁装回字槽，让招牌重新亮起来。",
    description: "在字匠铺里认一认偏旁，想一想字义，再把正确的部件装进字槽。锁定正字方向，不旋转、不镜像。",
    band: "1-2",
    icon: "字",
    objectiveId: "chn.g12.radical",
    estimatedMinutes: "2–3 分钟",
    tags: ["形旁表意", "部件拼装", "字义辨析"],
  },
  {
    id: "c02",
    subject: "chinese",
    zone: "chinese",
    stationIndex: 1,
    title: "诗词灯阵",
    place: "灯影诗廊",
    summary: "排好诗句，点亮诗廊里的每一盏灯。",
    description: "诗句被风吹乱了。观察灯上的诗句和意象，按顺序把灯点亮，让诗廊重新亮起来。",
    band: "3-4",
    icon: "诗",
    objectiveId: "chn.g34.poem",
    estimatedMinutes: "3–4 分钟",
    tags: ["诗句排序", "意象理解", "古诗积累"],
  },
  {
    id: "c03",
    subject: "chinese",
    zone: "chinese",
    stationIndex: 2,
    title: "成语飞桥",
    place: "峡谷飞桥",
    summary: "读情境、选成语，为断桥安上合适的桥板。",
    description: "峡谷上的飞桥断成了几段。每段桥板都藏着一个情境，只有最合适的成语才能让桥合拢。",
    band: "5-6",
    icon: "桥",
    objectiveId: "chn.g56.idiom",
    estimatedMinutes: "3–4 分钟",
    tags: ["成语语境", "近义辨析", "说明理由"],
  },
  {
    id: "m01",
    subject: "math",
    zone: "math",
    stationIndex: 0,
    title: "果园装箱",
    place: "果园仓",
    summary: "数一数、分一分，把果子正好装进箱子。",
    description: "果园丰收啦！按照箱子上的数量要求，摘果子、装一装、分一分，把果子刚刚好装进箱子。",
    band: "1-2",
    icon: "果",
    objectiveId: "math.g12.numberbonds",
    estimatedMinutes: "2–3 分钟",
    tags: ["20 以内加减", "数的分合", "动手装箱"],
  },
  {
    id: "m02",
    subject: "math",
    zone: "math",
    stationIndex: 1,
    title: "分数披萨店",
    place: "披萨厨房",
    summary: "切开披萨、分好份数，再端给客人。",
    description: "小动物们来订披萨啦！先平均切分，再按份数取餐，比较一下谁的那份更多。",
    band: "3-4",
    icon: "分",
    objectiveId: "math.g34.fraction.intro",
    estimatedMinutes: "3–4 分钟",
    tags: ["分数单位", "同分母比较", "同分母加减"],
  },
  {
    id: "m03",
    subject: "math",
    zone: "math",
    stationIndex: 2,
    title: "几何搭建师",
    place: "搭建场",
    summary: "用小方块搭出长方体，观察体积和表面积。",
    description: "为小镇搭建一座长方体仓库！一块一块放好小方块，数清体积，再算出需要刷漆的面的数量。",
    band: "5-6",
    icon: "形",
    objectiveId: "math.g56.volume",
    estimatedMinutes: "3–4 分钟",
    tags: ["体积", "表面积", "空间想象"],
  },
  {
    id: "e01",
    subject: "english",
    zone: "english",
    stationIndex: 0,
    title: "字母回声谷",
    place: "回声湾",
    summary: "听清首音和单词，找到对应的回声石。",
    description: "回声谷里藏着好多声音。仔细听一听，找到以这个音开头的小物件或听到的单词。",
    band: "1-2",
    icon: "听",
    objectiveId: "eng.g12.listen",
    estimatedMinutes: "2–3 分钟",
    tags: ["首音听辨", "基础词汇", "听音选图"],
  },
  {
    id: "e02",
    subject: "english",
    zone: "english",
    stationIndex: 1,
    title: "单词集市",
    place: "集市街",
    summary: "挑选字母，把单词端端正正拼到招牌上。",
    description: "集市上的招牌掉了几块字母。按照中文提示，把字母按顺序点出来，拼成正确的单词。",
    band: "3-4",
    icon: "词",
    objectiveId: "eng.g34.spelling",
    estimatedMinutes: "3–4 分钟",
    tags: ["单词拼写", "词义匹配", "字母顺序"],
  },
  {
    id: "e03",
    subject: "english",
    zone: "english",
    stationIndex: 2,
    title: "问路小镇",
    place: "小镇路口",
    summary: "先礼貌问路，再听清路线，把信送到目的地。",
    description: "你是小镇的小邮差。先选一句礼貌的问路问句，听懂居民的回答，再在路口选对方向。",
    band: "5-6",
    icon: "路",
    objectiveId: "eng.g56.directions",
    estimatedMinutes: "3–4 分钟",
    tags: ["问路问句", "方位听力", "路线执行"],
  },
  {
    id: "s01",
    subject: "science",
    zone: "science",
    stationIndex: 0,
    title: "光影剧场",
    place: "幕布剧场",
    summary: "移动灯和影子偶，让幕布上的影子听你的话。",
    description: "幕布亮起来了！移动小灯的位置，观察影子的大小和位置怎样变化，完成剧场的小任务。",
    band: "1-2",
    icon: "影",
    objectiveId: "sci.g12.shadow",
    estimatedMinutes: "2–4 分钟",
    tags: ["观察影子", "光源位置", "实验调参"],
  },
  {
    id: "s02",
    subject: "science",
    zone: "science",
    stationIndex: 1,
    title: "电路小屋",
    place: "电路小屋",
    summary: "接好导线、合上开关，点亮小屋的灯。",
    description: "小屋的灯还没亮。连接电路、测试材料，分清导体和绝缘体，再找出断路的地方修好它。",
    band: "3-4",
    icon: "电",
    objectiveId: "sci.g34.circuit",
    estimatedMinutes: "3–4 分钟",
    tags: ["闭合回路", "导体绝缘体", "故障排查"],
  },
  {
    id: "s03",
    subject: "science",
    zone: "science",
    stationIndex: 2,
    title: "生态补给站",
    place: "生态温室",
    summary: "把草、兔子和狐狸连成食物链，看看生态怎样保持平衡。",
    description: "温室里的居民饿了。按“谁被谁吃”的顺序把它们连起来，再想想如果数量变化会发生什么。",
    band: "5-6",
    icon: "生",
    objectiveId: "sci.g56.foodweb",
    estimatedMinutes: "3–4 分钟",
    tags: ["食物链", "食物网", "生态平衡"],
  },
];

export const TEMPLATES_BY_ID: Record<string, TemplateDef> = Object.fromEntries(
  TEMPLATES.map((t) => [t.id, t]),
);

export const TEMPLATES_BY_SUBJECT: Record<SubjectId, TemplateDef[]> = {
  chinese: TEMPLATES.filter((t) => t.subject === "chinese").sort((a, b) => a.stationIndex - b.stationIndex),
  math: TEMPLATES.filter((t) => t.subject === "math").sort((a, b) => a.stationIndex - b.stationIndex),
  english: TEMPLATES.filter((t) => t.subject === "english").sort((a, b) => a.stationIndex - b.stationIndex),
  science: TEMPLATES.filter((t) => t.subject === "science").sort((a, b) => a.stationIndex - b.stationIndex),
};

export const DIFFICULTY_LABELS: Record<1 | 2 | 3, string> = {
  1: "基础",
  2: "进阶",
  3: "挑战",
};

export const ZONE_META: Record<Exclude<SubjectId, never>, { name: string; eyebrow: string; description: string }> = {
  chinese: { name: "字林书院", eyebrow: "语文", description: "墨香、银杏与灯火，在诗句和汉字里寻宝。" },
  math: { name: "齿轮工坊", eyebrow: "数学", description: "齿轮咔哒转，数字和图形都有好办法。" },
  english: { name: "回声码头", eyebrow: "英语", description: "灯塔照着海面，单词和问候随潮声传来。" },
  science: { name: "万象实验室", eyebrow: "科学", description: "光、电与小小的生态瓶，等你动手做实验。" },
};
