import type { SubjectId, ZoneId } from "../core/types";

export type NpcZone = "hub" | SubjectId;

export interface NpcSpawn {
  id: string;
  zone: NpcZone;
  name: string;
  role: string;
  glyph: string;
  accent: string;
  outfit: string;
  hat: string;
  x: number;
  z: number;
  conversations: string[][];
}

/** One complete script: 2–3 lines shown in order. `{player}` is filled in by the world. */
type Conversation = readonly string[];

interface RoleDef {
  role: string;
  glyph: string;
  conversations: readonly Conversation[];
}

interface PaletteEntry {
  outfit: string;
  hat: string;
  accent: string;
}

type Rng = () => number;
type Point = readonly [x: number, z: number];
type IslandPlan = { names: string[]; palette: PaletteEntry[] };

interface SubjectRolePlan {
  /** Two alternatives per gameplay; every roster shows one role for each of the three. */
  themes: readonly [readonly RoleDef[], readonly RoleDef[], readonly RoleDef[]];
  /** A welcome role that knows all three gameplay spots. */
  general: RoleDef;
}

// ---------------------------------------------------------------------------
// Seeded randomness
// ---------------------------------------------------------------------------

/** Small, fast, seedable PRNG so a numeric seed always rebuilds the same island. */
function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a hash used to give every purpose its own independent random stream. */
function hashLabel(label: string): number {
  let hash = 2166136261;
  for (let i = 0; i < label.length; i++) {
    hash ^= label.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function streamSeed(seed: number, label: string): number {
  return (seed ^ hashLabel(label)) >>> 0;
}

/** Page-load seed: crypto when the browser allows it, Math.random as a fallback. */
function randomSeed(): number {
  const source = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (source && typeof source.getRandomValues === "function") {
    try {
      const buffer = new Uint32Array(1);
      source.getRandomValues(buffer);
      return buffer[0] >>> 0;
    } catch {
      // Some locked-down runtimes expose crypto but refuse to fill buffers.
    }
  }
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const held = out[i];
    out[i] = out[j];
    out[j] = held;
  }
  return out;
}

function pick<T>(items: readonly T[], rng: Rng): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

function cloneSpawn(spawn: NpcSpawn): NpcSpawn {
  return { ...spawn, conversations: spawn.conversations.map((version) => version.slice()) };
}

// ---------------------------------------------------------------------------
// Zones and spawn points
// ---------------------------------------------------------------------------

const ZONES: readonly ZoneId[] = ["hub", "chinese", "math", "english", "science"];

/** hub gets 7 NPCs, every subject scene gets 4. */
const ROSTER_SIZES: Record<NpcZone, number> = { hub: 7, chinese: 4, math: 4, english: 4, science: 4 };

/**
 * Guaranteed neighbours near each spawn plaza. Never shuffled and never moved:
 * they sit clear of the main x=0 / z=0 paths, the hub's central star tree and
 * the subject zones' fountains and stations.
 */
const FIXED_SPAWNS: readonly Point[] = [
  [-4.8, 9.7],
  [4.8, 9.7],
];

/**
 * The twelve outer-ring spots. All of them are off the main x=0 / z=0 paths;
 * a roster takes a random, non-repeating subset of these (hub 5, subjects 2).
 */
const RING_SPAWNS: readonly Point[] = [
  [16.45, 9.5],
  [9.5, 16.45],
  [-9.5, 16.45],
  [-16.45, 9.5],
  [-16.45, -9.5],
  [-9.5, -16.45],
  [9.5, -16.45],
  [16.45, -9.5],
  [16.26, 16.26],
  [-16.26, 16.26],
  [-16.26, -16.26],
  [16.26, -16.26],
];

// ---------------------------------------------------------------------------
// Island-wide pools
// ---------------------------------------------------------------------------

/** 40 friendly nicknames, dealt out without repeats so every NPC on the island is unique. */
const NAMES: readonly string[] = [
  "小满",
  "果果",
  "豆豆",
  "团团",
  "米粒",
  "阿星",
  "跳跳",
  "小橙",
  "糖糖",
  "云朵",
  "小鹿",
  "青禾",
  "布丁",
  "晴晴",
  "栗子",
  "小葵",
  "阿木",
  "雪梨",
  "牛牛",
  "小舟",
  "麦芽",
  "桃桃",
  "可可",
  "闪闪",
  "小北",
  "乐乐",
  "汤圆",
  "阿芽",
  "薄荷",
  "小禾",
  "元宝",
  "花卷",
  "泡芙",
  "铃铛",
  "海风",
  "海盐",
  "小柚",
  "山竹",
  "阿飞",
  "点点",
];

/**
 * 24 hand-tuned outfit/hat/accent triples. Outfits and hats are bright and
 * friendly on the lighter procedural NPC bodies, no combination repeats on a
 * single island, none copies the four existing explorer palettes, and every
 * accent is dark enough to carry cream or white badge text at WCAG AA (all ≥ 4.5:1).
 */
const PALETTE: readonly PaletteEntry[] = [
  { outfit: "#F4A261", hat: "#4D8B7D", accent: "#A8552B" },
  { outfit: "#7FB8DE", hat: "#F5C95C", accent: "#2E6E93" },
  { outfit: "#8FCBA3", hat: "#F2A65A", accent: "#3B7A5A" },
  { outfit: "#C9A7EB", hat: "#F4D35E", accent: "#6A4A9C" },
  { outfit: "#F2C14E", hat: "#3F8A8A", accent: "#8C6410" },
  { outfit: "#6FC4B8", hat: "#F28B6B", accent: "#25746B" },
  { outfit: "#E58FB7", hat: "#6788C4", accent: "#9B3E6E" },
  { outfit: "#9BCB6B", hat: "#E07A5F", accent: "#4C7A2B" },
  { outfit: "#6C9BD2", hat: "#F4D8A8", accent: "#355F99" },
  { outfit: "#F5A9A0", hat: "#7A9E6B", accent: "#A94E45" },
  { outfit: "#8E9FE8", hat: "#F6B26B", accent: "#4B5AA8" },
  { outfit: "#F4978E", hat: "#5DA9A0", accent: "#A84A45" },
  { outfit: "#B7A6F0", hat: "#F29E8E", accent: "#5A49A6" },
  { outfit: "#78C6A3", hat: "#F7CE6B", accent: "#2E7B5C" },
  { outfit: "#F2B48A", hat: "#7C6BB8", accent: "#A65D24" },
  { outfit: "#D9A6E0", hat: "#58A88C", accent: "#8A4B9C" },
  { outfit: "#F08AA0", hat: "#4F9BB8", accent: "#A63A57" },
  { outfit: "#A8D5A2", hat: "#D97A9E", accent: "#4F7A3F" },
  { outfit: "#5EC1D9", hat: "#F6A96B", accent: "#1E6C82" },
  { outfit: "#F28B6B", hat: "#5B8FB9", accent: "#A8452D" },
  { outfit: "#9FA8DA", hat: "#E9A23B", accent: "#4A5596" },
  { outfit: "#F6C46A", hat: "#6BA292", accent: "#8A5A14" },
  { outfit: "#7CC6D6", hat: "#E07FA3", accent: "#226E7E" },
  { outfit: "#EFA5C2", hat: "#6E9F72", accent: "#A24A72" },
];

// ---------------------------------------------------------------------------
// Hub roles (10 roles, 7 drawn per island)
// ---------------------------------------------------------------------------

const HUB_ROLES: readonly RoleDef[] = [
  {
    role: "花匠",
    glyph: "花",
    conversations: [
      [
        "欢迎来到星芽广场，{player}！",
        "小岛长大了一圈，我在外圈小路旁新种了一圈会发光的小花。",
        "你跳一跳的时候，说不定能听见它们咯咯笑呢。",
      ],
      [
        "你闻到了吗？风里有青草和阳光的味道。",
        "四个学科门旁的草丛都是我打理的，最近又来了不少新朋友一起照顾它们。",
        "慢慢走、慢慢看，小岛每天都在悄悄变漂亮。",
      ],
      [
        "我的小水壶今天特别忙，外圈小路的花苗都在排队喝水。",
        "要是你在跳一跳里跳得高，记得帮我看看花坛后面有没有藏着新芽。",
        "别踩到小苗哦，它们胆子小，但很爱交朋友。",
      ],
    ],
  },
  {
    role: "邮差",
    glyph: "邮",
    conversations: [
      [
        "叮铃铃——邮差到！",
        "最近新朋友变多了，我沿着外圈小路跑一圈，邮包都鼓起来啦。",
        "要是有写给四个学科门的信，我闭着眼睛都能送到，不过可别让我猜谜语，我会想破帽子的。",
      ],
      [
        "{player}，你的脚步好轻快！",
        "我每天都要绕外圈小路走一圈，把大家的问候送到每个角落。",
        "听说小岛又变大了，我正在画新的送信地图，画到一半自己先迷路了，哈哈。",
      ],
      [
        "今天的信特别香，原来是花匠在信封上别了小花瓣。",
        "等你在跳一跳里刷新纪录，我要给你送一张自己画的“最会蹦跶奖”！",
        "对了，四个学科门最近都亮着灯，新朋友们正在那里等你呢。",
      ],
    ],
  },
  {
    role: "小画家",
    glyph: "画",
    conversations: [
      [
        "别动别动，就这样！你身后那片云像不像一只打哈欠的鲸鱼？",
        "我把小岛变大的样子画进了画里，外圈小路是彩虹色的。",
        "四个学科门、新朋友、还有跳一跳的你，我都想画进同一张画里。",
      ],
      [
        "{player}，来帮我挑个颜色吧！",
        "花匠说外圈小路的花是橘子味的晚霞色，我调了半天，总觉得还差一点点魔法。",
        "画完我就把它贴在广场的留言板上，让新朋友一来就能看见。",
      ],
      [
        "我的画笔今天有点调皮，把邮差的帽子画成了紫色。",
        "他说没关系，还挺好看，转身就沿着外圈小路送信去了。",
        "小岛变大了，我要画的地方也变多了，看来得再买一大盒颜料！",
      ],
    ],
  },
  {
    role: "故事姐姐",
    glyph: "故",
    conversations: [
      [
        "来，找个舒服的地方坐下，今天的故事和小岛有关。",
        "从前，星芽岛只有小小的一圈；现在它变大了，外圈小路上住满了新朋友。",
        "你想听花匠的种子历险，还是邮差的迷路地图？",
      ],
      [
        "{player}，你有没有发现，四个学科门就像四本立起来的书？",
        "每一本里都藏着好玩的故事，语文门里会飘出诗句，数学门里会滚出圆圆的披萨。",
        "至于英语门和科学门嘛……先保密，等你亲自去翻翻看。",
      ],
      [
        "今天的故事叫《跳一跳的小星星》。",
        "小星星每次只能跳一小步，可它天天练，后来居然跳到了外圈小路的尽头。",
        "它说，慢慢来，也是在往前走呀。",
      ],
    ],
  },
  {
    role: "星象迷",
    glyph: "星",
    conversations: [
      [
        "嘘——你看见那颗一闪一闪的小星星了吗？",
        "小岛变大以后，外圈小路的夜空更开阔了，我每天晚上都来数星星。",
        "昨晚数到一半，有颗星星“嗖”地跳了一下，我猜它也在玩跳一跳。",
      ],
      [
        "你回来啦，{player}！今天的天空像一大块撒了糖霜的蓝莓果冻。",
        "我正等着看流星雨，顺便给新朋友指路——瞧，四个学科门就在广场那头。",
        "星星不会催你，它们总是慢慢亮起来，你也别着急。",
      ],
      [
        "我画了一张外圈小路的观星地图，可星星老是换位置，我都改了三回啦。",
        "不过没关系，小岛变大了，能看到的好玩东西也变多了。",
        "要不要坐一会儿？今天的风很适合发呆。",
      ],
    ],
  },
  {
    role: "音乐家",
    glyph: "乐",
    conversations: [
      [
        "♪ 啦啦啦——听，是风在给外圈小路伴奏！",
        "我给新朋友们编了一首《星芽欢迎曲》，四个学科门各唱一个音。",
        "{player}，你随意跳一跳，我看看能不能踩出节奏来。",
      ],
      [
        "我的小鼓最近有点胖，敲起来像在笑。",
        "昨天我沿着外圈小路一边走一边演奏，花匠说花儿都跟着点头。",
        "等新朋友都到齐了，我们就在广场开一场露天音乐会！",
      ],
      [
        "嘘，你听——那扇门后面有叮叮咚咚的声音，像不像音符在排队？",
        "我一直想把跳一跳的声音也收进曲子里，可惜它太有活力，抢拍了！",
        "等你逛完四个学科门回来，记得告诉我哪一扇门的“歌声”最好听。",
      ],
    ],
  },
  {
    role: "小厨师",
    glyph: "厨",
    conversations: [
      [
        "咕嘟咕嘟——我的果酱锅正冒着甜气呢！",
        "小岛变大了，我准备多做几份小点心，分给外圈小路上的新朋友。",
        "不过得先问问花匠，别不小心把花坛里的草莓全摘光啦。",
      ],
      [
        "{player}，你饿不饿？我烤了一盘做成星星形状的小饼干。",
        "邮差说四个学科门那边也有好多新朋友，我正发愁怎么把点心送过去。",
        "你要是在跳一跳里跳得高，能不能帮我看看哪条路最近？",
      ],
      [
        "今天的新朋友特别多，我的特供“岛民饭团”都快不够分啦！",
        "有人吃到一颗甜甜的豆子，有人吃到一小片彩虹胡萝卜。",
        "生活就像饭团，咬开才知道里面藏着什么，哈哈。",
      ],
    ],
  },
  {
    role: "岛民向导",
    glyph: "导",
    conversations: [
      [
        "欢迎来到星芽岛！我是这里的岛民向导，很高兴认识你，{player}！",
        "广场那头是四个学科门，现在岛变大了，外圈小路上还多了不少新朋友。",
        "不着急，先四处走走，迷路了就喊我一声。",
      ],
      [
        "你看到外圈小路了吗？那是小岛长大后新铺的，绕着广场转一大圈。",
        "四个学科门：语文、数学、英语、科学，每一扇后面都有一片新天地。",
        "走到门前记得挥挥手，它们会亮起来回应你哦。",
      ],
      [
        "很多新朋友刚上岛时都怕生，其实大家都一样，先去说声“你好”就好啦。",
        "跳一跳区就在广场上，蹦跶几下，紧张就飞走了。",
        "逛累了就回广场歇歇脚，这里永远有人陪你聊天。",
      ],
    ],
  },
  {
    role: "风筝手",
    glyph: "风",
    conversations: [
      [
        "哇，今天的风正好！快看，我的风筝飞过外圈小路啦！",
        "风筝尾巴上挂着字母和数字，飞起来像一串会跳舞的小旗子。",
        "{player}，要不要试试？我还没教会它别往学科门里钻呢。",
      ],
      [
        "我沿着外圈小路放了一上午风筝，走到哪儿，风就跟到哪儿。",
        "小岛变大以后，能跑的地方多了，我的风筝也越来越累了。",
        "等它歇够了，我带它去看四个学科门：它最喜欢语文门，说那里有诗的香味。",
      ],
      [
        "刚才风筝线忽然一紧，我还以为钓到了一条云做的鱼！",
        "结果是个新朋友在跳一跳，蹦得老高，差点把我的风筝够下来。",
        "看来跳一跳和放风筝很配，一个往天上蹦，一个往天上望。",
      ],
    ],
  },
  {
    role: "灯笼匠",
    glyph: "灯",
    conversations: [
      [
        "这盏小灯笼是我刚做好的，晚上挂在门外，新朋友远远就能看见。",
        "我在外圈小路两旁挂了一串，风一吹，灯笼们就你推我我推你。",
        "四个学科门也各有各的颜色，晚上亮起来像四颗大糖果。",
      ],
      [
        "{player}，你来得正好，帮我扶一下灯笼骨架。",
        "这一盏想做成星星的形状，那一盏嘛……我想做成会跳的！",
        "要是它真能像跳一跳那样蹦起来，我就给它取名叫“灯笼界冠军”。",
      ],
      [
        "做灯笼的秘诀是耐心，纸要慢慢糊，光要慢慢透。",
        "小岛变大了，晚上要照亮的角落也多了，不过我从没觉得累。",
        "你看，每一盏灯笼里都住着一小团暖乎乎的光，像在跟路过的人说晚安。",
      ],
    ],
  },
];

// ---------------------------------------------------------------------------
// Subject roles: two themed alternatives per gameplay + one welcome role
// ---------------------------------------------------------------------------

const CHINESE_ROLE_PLAN: SubjectRolePlan = {
  themes: [
    // 汉字积木坊
    [
      {
        role: "搭字师",
        glyph: "字",
        conversations: [
          [
            "{player}，欢迎来到汉字积木坊！",
            "这里的偏旁和部件都做成了圆滚滚的积木，搭在一起，就能变出一个个汉字。",
            "别急着拼对，先摸摸每块积木的形状，它们会告诉你该怎么站。",
          ],
          [
            "我今天在汉字积木坊搭了一座“字塔”，搭到一半，一块积木偷偷滚去诗词灯阵了。",
            "没关系，这里的积木多得是，我再挑一块就好。",
            "你要不要也来搭一个？搭歪了也没事，歪歪扭扭的字也很有性格。",
          ],
        ],
      },
      {
        role: "偏旁收藏家",
        glyph: "偏",
        conversations: [
          [
            "我的小布袋里装满了偏旁，每一个都是我走遍书院“捡”来的宝贝。",
            "在汉字积木坊，它们能重新组合，变成你没见过的字宝宝。",
            "你最喜欢哪个偏旁？悄悄告诉我，我帮你找找它的好朋友。",
          ],
          [
            "嘘——你听，汉字积木坊那边有积木倒下来的声音，一定又是谁搭得太高了。",
            "我收藏了一整排“木”字旁的积木，它们站在一起，像一片小树林。",
            "等你在诗词灯阵和成语飞桥逛完，记得回来告诉我，哪个字最让你惊喜。",
          ],
        ],
      },
    ],
    // 诗词灯阵
    [
      {
        role: "守灯人",
        glyph: "灯",
        conversations: [
          [
            "傍晚到了，我要去诗词灯阵点灯啦。",
            "每一盏灯里都藏着一句诗，点亮的时候，诗句会像萤火虫一样轻轻飘出来。",
            "读诗不用赶，顺着灯一盏一盏走过去，心里就会亮堂堂的。",
          ],
          [
            "昨晚风大，诗词灯阵里有一盏灯晃得厉害，我守了它半宿。",
            "它说它没害怕，只是想凑近看看旁边的灯上写了什么诗。",
            "{player}，你路过的时候，也替我听听灯阵里有没有好玩的声音。",
          ],
        ],
      },
      {
        role: "拾句小童",
        glyph: "诗",
        conversations: [
          [
            "我提着小竹篮在诗词灯阵里走来走去，专门“捡”那些好听的句子。",
            "有的句子像糖，甜甜的；有的句子像风，凉丝丝的。",
            "捡到了我就放进篮子里，回家读给月亮听。",
          ],
          [
            "今天我在诗词灯阵捡到一句描写春天的诗，读着读着，鞋尖都沾上花香了。",
            "可惜我念不全，守灯人说，好诗要自己慢慢品，不能急着背答案。",
            "你也去灯阵里走走吧，说不定能捡到一句只属于你的诗。",
          ],
        ],
      },
    ],
    // 成语飞桥
    [
      {
        role: "铺桥匠",
        glyph: "桥",
        conversations: [
          [
            "小心脚下，我正给成语飞桥换新桥板呢。",
            "每块桥板上都刻着一个成语，桥板要按意思排好队，桥才走得稳。",
            "别担心，桥不高，掉下去也只是掉进软乎乎的云朵里。",
          ],
          [
            "{player}，你来得正好，帮我看看这块桥板该放哪儿？",
            "成语飞桥有个小脾气：光看字面可不行，得想想它真正想说什么。",
            "想不出来也没关系，先看看前后桥板给的小提示。",
          ],
        ],
      },
      {
        role: "桥头故事员",
        glyph: "成",
        conversations: [
          [
            "你知道成语飞桥的桥头为什么总围着一群小鸟吗？",
            "因为我一讲成语故事，它们就听得忘了扇翅膀。",
            "今天讲的是“拔苗助长”……哎呀，不能讲太快，你得自己先猜猜它想告诉我们什么。",
          ],
          [
            "成语飞桥上的每个成语，背后都藏着一个小故事。",
            "我小时候以为“画蛇添足”是真的给蛇画脚，还担心蛇穿不穿鞋呢。",
            "现在我知道啦，有些话不能只看表面，要往深处想一想。",
          ],
        ],
      },
    ],
  ],
  general: {
    role: "小书童",
    glyph: "书",
    conversations: [
      [
        "欢迎来到字林书院，{player}！",
        "书院里有三处好玩的地方：汉字积木坊、诗词灯阵，还有成语飞桥。",
        "想搭字就去积木坊，想读诗就去灯阵，想猜成语就去飞桥，我都给你记着呢。",
      ],
      [
        "我刚从汉字积木坊出来，又去诗词灯阵转了一圈，现在正要去成语飞桥。",
        "别看书院安安静静的，其实每个角落都在偷偷长出新故事。",
        "你慢慢逛，我在书院门口等你，有事就问！",
      ],
      [
        "今天来了个新朋友，站在汉字积木坊门口不敢进去，我就陪他搭了第一块积木。",
        "后来他自己跑去诗词灯阵了，还说要回来教我背诗。",
        "你看，勇敢一点点，就能认识好多新朋友。",
      ],
    ],
  },
};

const MATH_ROLE_PLAN: SubjectRolePlan = {
  themes: [
    // 果园装箱
    [
      {
        role: "装箱小能手",
        glyph: "箱",
        conversations: [
          [
            "嘿咻嘿咻——{player}，你来得正好，果园的果子熟啦！",
            "在果园装箱，要把苹果整整齐齐地码进箱子，不多不少刚刚好。",
            "我数着数着就馋了，你帮我盯着点，别让我偷偷吃掉一个。",
          ],
          [
            "今天果园装箱特别热闹，新来的小果子们挤在一起，谁都想睡最上面。",
            "我把它们按十个一组排好队，看起来就像一支整齐的小军队。",
            "装箱不是比谁快，是比谁装得又稳又清楚。",
          ],
        ],
      },
      {
        role: "果园记账员",
        glyph: "果",
        conversations: [
          [
            "我这本小账本，记的都是果园装箱的悄悄话。",
            "哪棵树结了几筐、哪一箱还差几个，账本上都要说得明明白白。",
            "你要不要帮我核对一下？数错了也没关系，果园的果子不会跑。",
          ],
          [
            "刚才一阵风吹过，把果园的叶子吹得哗啦啦响，我以为又有新果子掉下来了呢。",
            "在果园装箱，数清楚很重要，但比数清楚更重要的，是知道自己在数什么。",
            "我先把这一筐画下来，回头再慢慢算。",
          ],
        ],
      },
    ],
    // 分数披萨店
    [
      {
        role: "披萨小师傅",
        glyph: "芝",
        conversations: [
          [
            "欢迎光临分数披萨店！今天的披萨刚从烤炉里出来，香得能飘到齿轮塔顶。",
            "一张披萨切开，每一份就是它的一部分，这就是分数的小秘密。",
            "{player}，你想看看我是怎么把披萨切得一样大的吗？",
          ],
          [
            "我刚在分数披萨店切了一张“四等份”披萨，结果手一抖，有一块明显胖了一圈。",
            "小掌柜说没关系，重切一张就好，重要的是每一份要分得公平。",
            "公平这件事，在分数披萨店里可是头等大事。",
          ],
        ],
      },
      {
        role: "披萨店小掌柜",
        glyph: "披",
        conversations: [
          [
            "叮咚——分数披萨店开始营业啦！",
            "有客人要半张披萨，有客人要四分之一张，我得把每一份都数得清清楚楚。",
            "{player}，你要是来帮忙，可得先系好围裙，别被芝士粘住脚。",
          ],
          [
            "我把分数披萨店的菜单画成了圆圆的披萨，每一块上写着它占几分之几。",
            "有新朋友看着两块披萨发愁：大小不一样，分数却一样，这可怎么比？",
            "我笑着说，别急，咱们慢慢看，答案自己会浮出来。",
          ],
        ],
      },
    ],
    // 几何搭建师
    [
      {
        role: "几何搭建师",
        glyph: "形",
        conversations: [
          [
            "我正在几何搭建师的小工地上搭一座小塔，你要来当我的小助手吗？",
            "三角形的积木最稳当，四边形的积木会晃呀晃，你发现了吗？",
            "每一块积木都有自己的边和角，把它们放在一起，就能变出好多形状。",
          ],
          [
            "刚才一座小桥搭到一半，“哗啦”一声散了架，原来是底下少了一个稳稳的支撑。",
            "在几何搭建师这儿，失败没关系，散架的地方往往藏着新发现。",
            "我重新数了数边和角，这次搭得比刚才还要高！",
          ],
        ],
      },
      {
        role: "图形设计师",
        glyph: "图",
        conversations: [
          [
            "你看齿轮工坊的屋顶，是我用三角形和梯形“画”出来的哦。",
            "在几何搭建师那里，每一种形状都像一块会变魔术的积木。",
            "{player}，你猜猜，圆圆的轮子为什么能滚得那么快？",
          ],
          [
            "我的设计桌上摊满了图形：有尖尖的三角形，有方方的正方形，还有胖乎乎的圆。",
            "几何搭建师的小秘诀是——先想清楚要搭什么，再挑合适的形状。",
            "要是挑错了也没关系，推倒重来，灵感常常就在第二遍里冒出来。",
          ],
        ],
      },
    ],
  ],
  general: {
    role: "齿轮小助手",
    glyph: "齿",
    conversations: [
      [
        "欢迎来到齿轮工坊，{player}！",
        "这里有三个好玩的地方：果园装箱、分数披萨店，还有几何搭建师。",
        "想数果子就去果园，想吃披萨就去披萨店，想搭积木就去几何搭建师，我带路！",
      ],
      [
        "刚刚我在果园装箱帮了一会儿忙，又跑去分数披萨店闻了闻香味。",
        "现在我准备去几何搭建师那里看看，听说有人用三角形搭了一座“不会倒的塔”。",
        "你慢慢逛，齿轮工坊的每个角落都藏着好玩的数。",
      ],
      [
        "新朋友问我，数学是不是很难？我说，你先去果园装箱试一箱果子。",
        "等他装完，发现自己已经在用数学啦，眼睛都亮了。",
        "在齿轮工坊，数学不是难题，是一双会发现的眼睛。",
      ],
    ],
  },
};

const ENGLISH_ROLE_PLAN: SubjectRolePlan = {
  themes: [
    // 字母回声谷
    [
      {
        role: "回声谷领唱员",
        glyph: "A",
        conversations: [
          [
            "Hello, {player}！欢迎来到字母回声谷！",
            "在这里喊一声字母，山谷就会用软绵绵的声音回给你。",
            "别害羞，大声一点，回声会陪你一起唱。",
          ],
          [
            "今天我在字母回声谷领唱，一只海鸥跟着“啊啊”地学，把大家都逗笑了。",
            "每个字母都有自己的声音，有的像小鼓，有的像风铃。",
            "仔细听回声，你会发现字母在悄悄跟你打招呼。",
          ],
        ],
      },
      {
        role: "回声谷小录音师",
        glyph: "E",
        conversations: [
          [
            "嘘——我在字母回声谷录声音呢，别把山谷吓跑了。",
            "你听，这个音又轻又短，那个音又长又亮，它们住在不同的字母里。",
            "等我把它们剪成一首歌，就放给码头上的新朋友听。",
          ],
          [
            "我的录音机刚刚录到一段特别可爱的回声，像有一只小螃蟹在念字母。",
            "在字母回声谷，听清楚比说得快更重要。",
            "{player}，你也来念一个，我帮你听一听？",
          ],
        ],
      },
    ],
    // 单词集市
    [
      {
        role: "单词集市小摊主",
        glyph: "W",
        conversations: [
          [
            "来瞧一瞧看一看，单词集市开张啦！",
            "我的小摊上摆满了单词卡片，每张卡片都藏着一个画面。",
            "在单词集市，把词和它的样子对上号，就能把它们带回家啦。",
          ],
          [
            "刚才有位新朋友来单词集市，对着一张小猫卡片，学了一声“喵”，把我笑坏了。",
            "我没有笑话他，只是把卡片翻过来，告诉他这张卡片上的小家伙用英语怎么说。",
            "记单词就像交朋友，见得多、叫得勤，慢慢就熟啦。",
          ],
        ],
      },
      {
        role: "集市插画师",
        glyph: "P",
        conversations: [
          [
            "我在给单词集市画新招牌，画一只戴着船长帽的猫，怎么样？",
            "在单词集市，每个单词都值得一张漂亮的画，因为画能帮人记住它的样子。",
            "{player}，你想给哪个单词画一张画？",
          ],
          [
            "我的颜料盘被单词集市的风吹成了彩虹，连旁边卖水果的摊子都沾上了颜色。",
            "我把苹果画得红彤彤的，又在旁边写上它的英文名，路过的小朋友一眼就记住啦。",
            "不过记住单词的秘诀可不是只看画，还要自己大声读出来哦。",
          ],
        ],
      },
    ],
    // 问路小镇
    [
      {
        role: "指路小向导",
        glyph: "R",
        conversations: [
          [
            "欢迎来到问路小镇！{player}，你想先去哪儿逛逛呀？",
            "沿着这条弯弯的小路往前走，看到会转的风车就向左拐。",
            "在问路小镇，把方向说清楚，别人就能顺利找到目的地啦。",
          ],
          [
            "今天我在问路小镇帮三位新朋友指了路，一位去找面包店，一位去找灯塔，还有一位……去找一只走丢的鸭子。",
            "我问路的时候喜欢用上“左、右、直走”，手也跟着比划，这样最清楚。",
            "要是没听懂，别怕，请对方再说一遍就好。",
          ],
        ],
      },
      {
        role: "路牌小管家",
        glyph: "S",
        conversations: [
          [
            "问路小镇的每一块路牌，都是我一块一块擦亮的。",
            "路牌上的箭头指向不同的地方，可别小看它们，它们都是小镇的小向导。",
            "{player}，你能帮我看看哪块路牌歪了吗？",
          ],
          [
            "风把问路小镇的一块路牌吹歪了，结果邮差在原地转了三圈。",
            "我赶紧把它扶正，他这才拍拍帽子，笑着继续送信去了。",
            "在问路小镇，一个小小的方向词，就能帮上大忙呢。",
          ],
        ],
      },
    ],
  ],
  general: {
    role: "码头小水手",
    glyph: "H",
    conversations: [
      [
        "Ahoy，{player}！欢迎来到回声码头！",
        "码头上有三个好玩的地方：字母回声谷、单词集市，还有问路小镇。",
        "想听回声就往山谷走，想逛小摊就往集市走，想认路就往小镇走。",
      ],
      [
        "我刚把船系好，就听见字母回声谷那边传来阵阵“Hello”，声音大得差点把帆吹起来。",
        "单词集市今天也热闹，问路小镇还有新朋友在学怎么拐弯。",
        "你慢慢逛，我把船停在这儿，随时等你回来。",
      ],
      [
        "新朋友第一次来码头，站在字母回声谷门口，紧张得不敢开口说英语。",
        "我告诉他，说错了也没关系，海浪每天哗啦啦地说个不停，它可从来不害羞。",
        "后来他学会了一句“Hello”，声音比汽笛还响亮！",
      ],
    ],
  },
};

const SCIENCE_ROLE_PLAN: SubjectRolePlan = {
  themes: [
    // 光影剧场
    [
      {
        role: "光影放映员",
        glyph: "光",
        conversations: [
          [
            "灯光暗下来，光影剧场要开演啦！",
            "把手放在光前面，影子就会在幕布上变出小兔子、小鸟，还有大恐龙。",
            "在这里，光走直线，影子才会乖乖跟着你。",
          ],
          [
            "刚才我在光影剧场试新灯，一只蝴蝶停在灯罩上，幕布上立刻多了一朵会飞的花。",
            "影子的大小和形状，会跟着光源和物体的位置变来变去，可好玩了。",
            "{player}，你想演一个什么影子故事？",
          ],
        ],
      },
      {
        role: "影子小演员",
        glyph: "影",
        conversations: [
          [
            "嘘——我在光影剧场练一个新角色：一棵会走路的大树。",
            "在这里，我不用化妆，只要站对位置，光就会帮我“画”出影子。",
            "你要不要来当我的搭档？我们一人演树，一人演树上的小松鼠。",
          ],
          [
            "今天我在光影剧场演一只小狐狸，结果灯光一偏，我的影子变成了一只胖胖的熊。",
            "观众都笑啦，我也跟着笑，干脆就即兴演了一头“想当狐狸的熊”。",
            "光影剧场最好玩的地方，就是每次都有新意外。",
          ],
        ],
      },
    ],
    // 电路小屋
    [
      {
        role: "小电工",
        glyph: "电",
        conversations: [
          [
            "请小心别碰到线头，我正给电路小屋检查线路呢。",
            "电池、导线和小灯泡手拉手，围成一个圈，灯就会亮起来。",
            "要是哪里断开了，灯就不高兴地闭上眼，我得慢慢找出断掉的地方。",
          ],
          [
            "刚才电路小屋的灯一闪一闪，像在跟我眨眼睛。",
            "原来是有一根导线松了，我把它轻轻接好，屋里立刻亮堂堂的。",
            "{player}，你记住哦，电路小屋里的东西不能随便用手碰，要先问问大人或老师。",
          ],
        ],
      },
      {
        role: "灯泡调试员",
        glyph: "亮",
        conversations: [
          [
            "我这盏小灯泡是电路小屋里的“气氛担当”。",
            "它今天有点犯困，怎么按开关都不亮，我得检查是不是哪根线没接好。",
            "每个灯泡都有自己的小脾气，摸清了，就都好办。",
          ],
          [
            "在电路小屋，我最喜欢看灯泡亮起来的那一瞬间。",
            "啪嗒一声，小小的光把整个角落都照暖了，像一颗被点亮的小星星。",
            "不过要是灯泡不亮，也别急着换新的，先找找原因，说不定只是接触不良。",
          ],
        ],
      },
    ],
    // 生态补给站
    [
      {
        role: "生态观察员",
        glyph: "生",
        conversations: [
          [
            "轻一点走过去，池塘边有一只小青蛙在晒太阳。",
            "在生态补给站，我每天记录小动物和植物的变化，看看谁长高了，谁搬家了。",
            "{player}，你发现了什么有趣的小生命？",
          ],
          [
            "今天我在生态补给站观察到，池塘里的小鱼总爱躲在水草后面。",
            "它们是在玩捉迷藏，还是在找吃的呢？我打算多观察几天再下结论。",
            "做生态观察得有耐心，可不能只看一眼就急着说“我知道啦”。",
          ],
        ],
      },
      {
        role: "补给站小站长",
        glyph: "补",
        conversations: [
          [
            "欢迎来到生态补给站！这里负责给实验室的小动物和植物们补充能量。",
            "有的需要干净的水，有的需要阳光，有的需要一点可以藏身的水草。",
            "每个小生命要的东西都不一样，得一个一个来。",
          ],
          [
            "我刚给生态补给站的小鱼换了水，又给花盆挪了个晒太阳的位置。",
            "有个新朋友问我，为什么小鱼不能和仙人掌住在一起？",
            "我说，它们喜欢的家不一样呀，咱们得先了解它们，再照顾它们。",
          ],
        ],
      },
    ],
  ],
  general: {
    role: "实验小助手",
    glyph: "实",
    conversations: [
      [
        "欢迎来到万象实验室，{player}！",
        "这里有光影剧场、电路小屋，还有生态补给站。",
        "想看影子戏就去剧场，想研究小灯泡就去电路小屋，想照顾小生命就去补给站。",
      ],
      [
        "我刚从光影剧场出来，又去电路小屋看了看，现在正要去生态补给站给小鱼换水。",
        "实验室里每天都有新发现，只要多问一句“为什么”，故事就开始了。",
        "你慢慢逛，遇到问题就来找我。",
      ],
      [
        "新朋友第一次来实验室，站在光影剧场门口，连放大镜都不敢拿，怕把东西看坏了。",
        "我告诉他，放大镜只会把东西看得更清楚，不会弄坏什么。",
        "后来他趴在地上看蚂蚁看了好久，差点忘了吃饭。",
      ],
    ],
  },
};

const SUBJECT_ROLE_PLANS: Record<SubjectId, SubjectRolePlan> = {
  chinese: CHINESE_ROLE_PLAN,
  math: MATH_ROLE_PLAN,
  english: ENGLISH_ROLE_PLAN,
  science: SCIENCE_ROLE_PLAN,
};

// ---------------------------------------------------------------------------
// Roster assembly
// ---------------------------------------------------------------------------

/** Name and colour slots are cut from the same island-wide offsets. */
function zoneOffset(zone: NpcZone): number {
  let offset = 0;
  for (const current of ZONES) {
    if (current === zone) break;
    offset += ROSTER_SIZES[current];
  }
  return offset;
}

/**
 * The two fixed neighbours stay first. The rest are a random, non-repeating
 * draw from the outer ring so no two NPCs in a zone ever share a spot.
 */
function positionsFor(zone: NpcZone, rng: Rng): Point[] {
  const extra = ROSTER_SIZES[zone] - FIXED_SPAWNS.length;
  return [...FIXED_SPAWNS, ...shuffle(RING_SPAWNS, rng).slice(0, extra)];
}

/** 7 distinct roles out of 10, then shuffled across the 7 spawn points. */
function hubRolesFor(rng: Rng): RoleDef[] {
  return shuffle(HUB_ROLES, rng).slice(0, ROSTER_SIZES.hub);
}

/**
 * One role for each of the three gameplays (each picked from its two
 * alternatives) plus the welcome role, then shuffled across the four NPCs.
 * This keeps all three themes represented while role assignment stays random.
 */
function subjectRolesFor(subject: SubjectId, rng: Rng): RoleDef[] {
  const plan = SUBJECT_ROLE_PLANS[subject];
  const themed = plan.themes.map((options) => pick(options, rng));
  return shuffle([...themed, plan.general], rng);
}

/**
 * Random wandering NPCs for the hub and the four subject zones.
 *
 * A director is meant to live for one WorldEngine session: rosters are built
 * lazily the first time a zone is asked for and cached afterwards, so leaving
 * and re-entering a zone keeps the same neighbours. Seeds, names and colour
 * triples are island-wide, which means every NPC is unique across all zones,
 * while a numeric seed reproduces the whole island and keeps each zone's
 * roster independent of the order in which zones are visited. `rosterFor`
 * hands out deep copies, so callers may freely sort or edit the result.
 */
export class NpcDirector {
  readonly seed: number;
  private readonly rosters = new Map<NpcZone, NpcSpawn[]>();
  private plan: IslandPlan | null = null;

  constructor(seed?: number) {
    this.seed = seed !== undefined && Number.isFinite(seed) ? seed >>> 0 : randomSeed();
  }

  rosterFor(zone: NpcZone): NpcSpawn[] {
    let roster = this.rosters.get(zone);
    if (!roster) {
      roster = this.buildRoster(zone);
      this.rosters.set(zone, roster);
    }
    return roster.map(cloneSpawn);
  }

  /** Lazily deals the island-wide name and colour pools on the first request. */
  private islandPlan(): IslandPlan {
    if (!this.plan) {
      this.plan = {
        names: shuffle(NAMES, mulberry32(streamSeed(this.seed, "npc-names"))),
        palette: shuffle(PALETTE, mulberry32(streamSeed(this.seed, "npc-palette"))),
      };
    }
    return this.plan;
  }

  private buildRoster(zone: NpcZone): NpcSpawn[] {
    const plan = this.islandPlan();
    const offset = zoneOffset(zone);
    const rng = mulberry32(streamSeed(this.seed, `npc-zone:${zone}`));
    const roles = zone === "hub" ? hubRolesFor(rng) : subjectRolesFor(zone, rng);
    const positions = positionsFor(zone, rng);

    return positions.map(([x, z], index) => {
      const role = roles[index];
      const colors = plan.palette[offset + index];
      return {
        id: `npc-${zone}-${index + 1}`,
        zone,
        name: plan.names[offset + index],
        role: role.role,
        glyph: role.glyph,
        accent: colors.accent,
        outfit: colors.outfit,
        hat: colors.hat,
        x,
        z,
        conversations: shuffle(role.conversations, rng).map((version) => [...version]),
      };
    });
  }
}
