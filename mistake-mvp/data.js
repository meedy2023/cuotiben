/* MVP 数据层：一个单元的知识图谱、错因体系、种子错题、变式题库 */
window.MVP_DATA = (function () {
  'use strict';

  var UNIT = {
    id: 'u1',
    title: '外研三上 · Welcome + Unit 1-6',
    subtitle: '2024 版全册 7 个单元 · 214 个必掌握词',
    source: '两页作业照片识别复核',
    seedNote: '红勾不收、红叉/红圈才收；低置信条目需家长确认。',
    sessionSize: 4,
    masteryP: 0.85,
    masteryStreak: 2
  };

  var SKILLS = [
    { id: 'S1', name: '文具名词拼写', level: 1, prereq: [], desc: 'pencil / ruler / pen / book / bag / school / pencil case / eraser' },
    { id: 'S2', name: '功能词与固定结构', level: 2, prereq: ['S1'], desc: 'Look at... / What\'s / Let\'s / for / there / please / too' },
    { id: 'S3', name: 'Is it a ...? 疑问句', level: 3, prereq: ['S1', 'S2'], desc: '疑问语序 + 不定冠词 a' },
    { id: 'S4', name: 'Yes / No 问答匹配', level: 4, prereq: ['S3'], desc: '答句要与图片或语境一致' },
    { id: 'S5', name: '书写规范', level: 2, prereq: [], desc: '首字母大写、词间空格、缩写撇号、句末标点' },
    { id: 'W', name: 'Welcome 预备', level: 0, prereq: [], desc: 'Welcome to school · 31 个必掌握词' },
    { id: 'U1', name: 'U1 交朋友', level: 1, prereq: [], desc: "Let's be friends · 40 个必掌握词" },
    { id: 'U2', name: 'U2 我的文具', level: 2, prereq: [], desc: 'My school things · 29 个必掌握词' },
    { id: 'U3', name: 'U3 多彩世界', level: 3, prereq: [], desc: "It's a colourful world · 28 个必掌握词" },
    { id: 'U4', name: 'U4 玩转数字', level: 4, prereq: [], desc: 'Fun with numbers · 33 个必掌握词' },
    { id: 'U5', name: 'U5 我们一家人', level: 5, prereq: [], desc: "We're family · 25 个必掌握词" },
    { id: 'U6', name: 'U6 甜蜜的家', level: 6, prereq: [], desc: 'My sweet home · 28 个必掌握词' }
  ];

  var ERROR_TAGS = [
    { id: 'spell.omission', name: '漏字母', skill: 'S1' },
    { id: 'spell.substitution', name: '拼写错误', skill: 'S1' },
    { id: 'syntax.article', name: '缺冠词 a', skill: 'S3' },
    { id: 'syntax.preposition', name: '缺介词 at', skill: 'S2' },
    { id: 'syntax.contraction', name: '缩写与撇号', skill: 'S2' },
    { id: 'qa.mismatch', name: '问答与语境不符', skill: 'S4' },
    { id: 'mechanics.capital', name: '首字母大写', skill: 'S5' },
    { id: 'mechanics.spacing', name: '词间空格', skill: 'S5' }
  ];

  /* 种子错题：视觉识别逐题复核后的结果（详见 ocr_recognized.json）。
     confidence: high / medium / low；needConfirm=true 的条目在核对页会高亮，家长确认后才算数。 */
  var SEED_MISTAKES = [
    { id: 'R01', page: '第1页 1(1)', prompt: 'This is ______.（橡皮图）', visual: 'eraser', child: 'eraxer', correct: 'eraser', tag: 'spell.substitution', skill: 'S1', confidence: 'high', needConfirm: false, mark: '叉 -8' },
    { id: 'R02', page: '第1页 1(3)', prompt: 'This is ______.（书包图）', visual: 'bag', child: 'schllobag', correct: 'schoolbag', tag: 'spell.substitution', skill: 'S1', confidence: 'medium', needConfirm: true, mark: '划线' },
    { id: 'R03', page: '第1页 1(5)', prompt: 'This is ______.（书图）', visual: 'book', child: 'book', correct: 'a book', tag: 'syntax.article', skill: 'S3', confidence: 'medium', needConfirm: true, mark: '叉 -2' },
    { id: 'R04', page: '第1页 1(8)', prompt: 'This is ______.（钢笔图）', visual: 'pen', child: 'pen', correct: 'a pen', tag: 'syntax.article', skill: 'S3', confidence: 'medium', needConfirm: true, mark: '叉 -2' },
    { id: 'R05', page: '第1页 2 对话', prompt: '— My pen is red. — How about your pen?', visual: 'pen', child: 'Mypen is green.', correct: 'My pen is green.', tag: 'mechanics.spacing', skill: 'S5', confidence: 'medium', needConfirm: true, mark: '叉 -2 + 红圈' },
    { id: 'R06', page: '第1页 2(2)', prompt: '______ your bag.（整理书包图）', visual: 'bag', child: 'ySock（字迹待核对）', correct: 'Look at', tag: 'syntax.preposition', skill: 'S2', confidence: 'low', needConfirm: true, mark: '红圈 -1', note: '字迹潦草，正确答案需家长对照原图确认' },
    { id: 'R07', page: '第1页 2(3)', prompt: 'I have a ______.（铅笔图）', visual: 'pencil', child: 'penell', correct: 'pencil', tag: 'spell.substitution', skill: 'S1', confidence: 'high', needConfirm: false, mark: '叉 -4' },
    { id: 'R08', page: '第1页 2(4)', prompt: 'This is my ______.（铅笔盒图）', visual: 'pencilcase', child: 'penellcase', correct: 'pencil case', tag: 'spell.substitution', skill: 'S1', confidence: 'high', needConfirm: false, mark: '叉 -2' },
    { id: 'R09', page: '第2页 3(2)', prompt: 'Is it ______?（猜物对话）', visual: 'pen', child: 'pen', correct: 'a pen', tag: 'syntax.article', skill: 'S3', confidence: 'high', needConfirm: false, mark: '叉 -2' },
    { id: 'R10', page: '第2页 3(4)', prompt: '补全整句：______ a pencil?', visual: 'pencil', child: 'Issit a pencil?', correct: 'Is it a pencil?', tag: 'mechanics.spacing', skill: 'S5', confidence: 'high', needConfirm: false, mark: '叉 -3' },
    { id: 'R11', page: '第2页 3(5)', prompt: 'Yes, ______.', visual: '', child: 'Yes, itis.', correct: 'Yes, it is.', tag: 'mechanics.spacing', skill: 'S5', confidence: 'medium', needConfirm: true, mark: '勾（连写仍待核对）' },
    { id: 'R12', page: '第2页 4(1)', prompt: 'f _ nd 发现，找到', visual: '', child: 'fond', correct: 'find', tag: 'spell.omission', skill: 'S1', confidence: 'high', needConfirm: false, mark: '红圈' },
    { id: 'R13', page: '第2页 4(2)', prompt: 'th _ re 在那里', visual: '', child: 'thire', correct: 'there', tag: 'spell.omission', skill: 'S1', confidence: 'high', needConfirm: false, mark: '红圈' },
    { id: 'R14', page: '第2页 4(3)', prompt: 'pl _ ase 请', visual: '', child: 'plise', correct: 'please', tag: 'spell.omission', skill: 'S1', confidence: 'high', needConfirm: false, mark: '红圈' }
  ];

  /* 被红勾排除的候选：用于验证「红勾=写对，一律不报」这条铁律，绝不入库 */
  var OCR_EXCLUDED = [
    { page: '第1页 1(4/6/9)', child: 'Yes, it is. / No, it isn\'t. 圈选', reason: '三题旁均为红色长勾，答对' },
    { page: '第2页 5(1)', child: "What's", reason: '红勾，撇号已写出' },
    { page: '第2页 5(5)', child: "Let's", reason: '红勾，首字母大写且撇号正确' },
    { page: '第2页 4(4)(5) / 5(2)(3)(4)', child: 'look / for / ruler / red / too', reason: '全部红勾，答对' }
  ];

  /* 本单元词表：识别结果一致性校正的锚点。AI 给出的 correct 若不在表中，
     不直接采信，交给核对页由家长确认（对应语文版用拼音表交叉校验的做法）。 */
  /* 教材词表：外研版（三起·孙有中）2024 三年级上册 Welcome + Unit 1-6 全册
     数据源：2024 版教材 Words and expressions，课件与词汇清单多来源交叉核对。
     每项 [英文, 中文, 类别]。类别用于按错因题型生成练习题：
     n名词 v动词 adj形容词 adv副词 prep介词 pron代词 num数词 int感叹词 conj连词
     art冠词 modal情态 contr缩写 qa问答词 capital需大写 phrase短语 */
  var CURRICULUM = {
    book: '外研版（三起·孙有中）2024 三年级上册',
    units: [
      { id: 'W', name: 'Welcome to school', words: [
        ['welcome', '受欢迎的', 'adj'], ['to', '向，到，往', 'prep'], ['school', '学校', 'n'],
        ['hi', '嘿，喂，你好', 'int'], ['I', '我', 'capital'], ['be', '是（am/is/are）', 'v'],
        ['what', '什么', 'qa'], ['your', '你的，你们的', 'pron'], ['name', '名字', 'n'],
        ['hello', '喂，你好', 'int'], ['my', '我的', 'pron'], ['bye', '再见', 'int'],
        ['have', '有，拥有', 'v'], ['a', '一个', 'art'], ['nice', '令人愉快的', 'adj'],
        ['day', '一天', 'n'], ['good', '好的', 'adj'], ['morning', '早晨，上午', 'n'],
        ['Ms', '女士', 'capital'], ['stand', '站立', 'v'], ['stand up', '站起来', 'phrase'],
        ['sit', '坐', 'v'], ['sit down', '坐下', 'phrase'], ['open', '打开', 'v'],
        ['book', '书', 'n'], ['close', '合上', 'v'], ['point', '指', 'v'], ['say', '说', 'v'],
        ['read', '阅读', 'v'], ['listen', '听', 'v'], ['write', '写', 'v']
      ]},
      { id: 'U1', name: "Unit 1 Let's be friends!", words: [
        ['to', '向，到，往', 'prep'], ['meet', '认识，结识', 'v'], ['you', '你，你们', 'pron'],
        ["let's", '让我们', 'contr'], ['friend', '朋友', 'n'], ['play', '玩，玩耍', 'v'],
        ['happy', '高兴的，快乐的', 'adj'], ['new', '新的', 'adj'], ['do', '做；构成疑问或否定', 'v'],
        ['they', '他们', 'pron'], ['welcome', '欢迎', 'int'], ['everyone', '每个人，人人', 'pron'],
        ['nine', '九', 'num'], ['she', '她', 'pron'], ['too', '也，还', 'adv'],
        ['we', '我们', 'pron'], ['from', '自，从，由', 'prep'], ['the', '这个；那个', 'art'],
        ['twin', '双胞胎中的一个', 'n'], ['he', '他', 'pron'], ['come', '来，来到', 'v'],
        ['and', '然后，接着；和', 'conj'], ['oh', '噢', 'int'], ['no', '不，不行', 'qa'],
        ['help', '帮助，帮忙', 'v'], ['here', '在这里', 'adv'], ['thank', '感谢', 'v'],
        ['together', '一起，一块儿', 'adv'], ['OK', '行，可以', 'capital'], ['great', '极棒的，极好的', 'adj'],
        ['song', '歌曲', 'n'], ['dear', '亲爱的', 'adj'], ['sing', '唱，歌唱', 'v'],
        ['now', '现在', 'adv'], ['know', '认识，知道', 'v'], ['our', '我们的', 'pron'],
        ['everybody', '每个人，人人', 'pron'], ['with', '和……一起', 'prep'], ['me', '我（宾格）', 'pron'],
        ['here you are', '给你', 'phrase']
      ]},
      { id: 'U2', name: 'Unit 2 My school things', words: [
        ['school', '学校', 'n'], ['thing', '东西', 'n'], ['pack', '收拾好，打包', 'v'],
        ['pen', '钢笔', 'n'], ['pencil', '铅笔', 'n'], ['pencil case', '笔袋，铅笔盒', 'phrase'],
        ['bag', '袋，包', 'n'], ['for', '为了', 'prep'], ['ruler', '尺子，直尺', 'n'],
        ['eraser', '橡皮', 'n'], ['this', '这，这个', 'pron'], ['in', '在……里', 'prep'],
        ['schoolbag', '书包', 'n'], ['not', '不，不是', 'adv'], ['that', '那，那个', 'pron'],
        ['yes', '是，对', 'qa'], ['guess', '猜，猜测', 'v'], ['find', '发现，找到', 'v'],
        ['lost and found', '失物招领', 'phrase'], ['bye', '再见，拜拜', 'int'], ['kid', '小孩，儿童', 'n'],
        ['care', '照顾，照料', 'v'], ['take care of', '照看，照料', 'phrase'], ['there', '在那里', 'adv'],
        ['please', '请', 'int'], ['back', '回到原处', 'adv'], ['come back', '回来', 'phrase'],
        ['look', '看，瞧，望', 'v'], ['look at', '看某人或某物', 'phrase']
      ]},
      { id: 'U3', name: "Unit 3 It's a colourful world!", words: [
        ['colourful', '颜色鲜艳的，色彩丰富的', 'adj'], ['world', '世界', 'n'], ['hooray', '好哇', 'int'],
        ['umbrella', '伞，雨伞', 'n'], ['clothes', '衣服，衣物', 'n'], ['red', '红色的', 'adj'],
        ['pink', '粉红色的', 'adj'], ['green', '绿色的', 'adj'], ['yellow', '黄色的', 'adj'],
        ['orange', '橘黄色的，橙色的', 'adj'], ['blue', '蓝色的', 'adj'], ['purple', '紫色的', 'adj'],
        ['rainbow', '彩虹', 'n'], ['want', '想要', 'v'], ['balloon', '气球', 'n'],
        ['colour', '颜色', 'n'], ['can', '能，会', 'modal'], ['see', '看见，看到', 'v'],
        ['right', '正确的，对的', 'adj'], ['first', '第一的；首先', 'num'], ['magical', '美妙的，有魔力的', 'adj'],
        ['fun', '有趣的，逗乐的', 'adj'], ['black', '黑色的', 'adj'], ['so', '这么，如此', 'adv'],
        ['many', '许多，大量', 'adj'], ['picture', '画，图画', 'n'], ['today', '今天', 'adv'],
        ['paint', '画，作画', 'v']
      ]},
      { id: 'U4', name: 'Unit 4 Numbers and animals', words: [
        ['number', '数，数字', 'n'], ['count', '数数', 'v'], ['how', '多少；怎样', 'qa'],
        ['bird', '鸟', 'n'], ['one', '一', 'num'], ['two', '二', 'num'], ['three', '三', 'num'],
        ['four', '四', 'num'], ['five', '五', 'num'], ['six', '六', 'num'], ['seven', '七', 'num'],
        ['eight', '八', 'num'], ['ten', '十', 'num'], ['eleven', '十一', 'num'], ['twelve', '十二', 'num'],
        ['rope', '绳', 'n'], ['who', '谁，什么人', 'qa'], ['make', '制作', 'v'],
        ['Chinese knot', '中国结', 'phrase'], ['beautiful', '美丽的', 'adj'], ['only', '仅仅', 'adv'],
        ['amazing', '令人惊讶的', 'adj'], ['show', '给……看', 'v'], ['baby', '幼崽，雏鸟', 'n'],
        ['cheep', '吱吱的叫声', 'int'], ['egg', '蛋', 'n'], ['hungry', '饥饿的', 'adj'],
        ['around', '环绕，在……周围', 'prep'], ['all', '全部，所有', 'adj'],
        ['all around', '处处，到处', 'phrase'], ['big', '大的', 'adj'], ['little', '小的', 'adj'],
        ['everywhere', '在各个地方，处处', 'adv']
      ]},
      { id: 'U5', name: 'Unit 5 Family', words: [
        ['family', '家庭，家人', 'n'], ['dad', '爸爸', 'n'], ['father', '爸爸', 'n'],
        ['mum', '妈妈', 'n'], ['mother', '妈妈', 'n'], ['brother', '哥哥，弟弟', 'n'],
        ['sister', '姐姐，妹妹', 'n'], ['grandpa', '祖父，外祖父', 'n'], ['grandfather', '祖父，外祖父', 'n'],
        ['grandma', '祖母，外祖母', 'n'], ['grandmother', '祖母，外祖母', 'n'], ['but', '但是，然而', 'conj'],
        ['people', '人，人们', 'n'], ['story', '故事', 'n'], ['cap', '帽子', 'n'],
        ['worry', '担心', 'v'], ['on', '在……上面', 'prep'], ['come on', '快点，加油', 'phrase'],
        ['photo', '照片，相片', 'n'], ['love', '爱，关爱', 'v'], ['Daddy', '爸爸', 'capital'],
        ['Mummy', '妈妈', 'capital'], ['where', '在哪里', 'qa'], ['dog', '狗', 'n'],
        ['box', '盒，箱', 'n']
      ]},
      { id: 'U6', name: 'Unit 6 My sweet home', words: [
        ['sweet', '甜蜜的', 'adj'], ['home', '家', 'n'], ['game', '游戏', 'n'],
        ['room', '房间', 'n'], ['living room', '客厅', 'phrase'], ['bedroom', '卧室', 'n'],
        ['bathroom', '浴室，卫生间', 'n'], ['kitchen', '厨房', 'n'], ['dining room', '餐厅', 'phrase'],
        ['door', '门', 'n'], ['chair', '椅子', 'n'], ['think', '想，认为', 'v'],
        ['under', '在……下面', 'prep'], ['bed', '床', 'n'], ['toy', '玩具', 'n'],
        ['miaow', '咪，喵（猫叫声）', 'int'], ['table', '桌子', 'n'], ['cat', '猫', 'n'],
        ['ball', '球', 'n'], ['their', '他们的', 'pron'], ['apple', '苹果', 'n'],
        ['share', '分享，共用', 'v'], ['put', '放', 'v'], ['cooking', '做饭', 'n'],
        ['sun', '太阳', 'n'], ['like', '喜欢', 'v'], ['run', '跑', 'v'], ['lucky', '幸运的', 'adj']
      ]}
    ]
  };

  var SENTENCES = {
    "to": "I go @@ school.",
    "meet": "Nice to @@ you.",
    "you": "How are @@?",
    "let's": "@@ play together.",
    "friend": "This is my @@.",
    "play": "Let's @@ together.",
    "happy": "I am @@.",
    "new": "This is my @@ friend.",
    "do": "@@ you know?",
    "they": "@@ are my friends.",
    "welcome": "@@ to our school.",
    "everyone": "Hello, @@!",
    "nine": "I am @@ years old.",
    "she": "@@ is my friend.",
    "too": "I am happy, @@.",
    "we": "@@ are friends.",
    "from": "I am @@ China.",
    "the": "Look at @@ rainbow.",
    "twin": "She is my @@ sister.",
    "he": "@@ is my friend.",
    "come": "Please @@ here.",
    "and": "This is Tom @@ this is Ann.",
    "oh": "@@, thank you!",
    "no": "@@, thanks.",
    "help": "Let me @@ you.",
    "here": "I am @@.",
    "thank": "@@ you very much.",
    "together": "Let's play @@.",
    "OK": "@@, let's go.",
    "great": "That's @@!",
    "song": "Let's sing a @@.",
    "dear": "Hello, @@ friend.",
    "sing": "Let's @@ a song.",
    "now": "Let's go @@.",
    "know": "I @@ you.",
    "our": "This is @@ school.",
    "everybody": "Hello, @@!",
    "with": "Come @@ me.",
    "me": "This is @@.",
    "here you are": "@@. Thank you.",
    "school": "This is my @@.",
    "thing": "What is this @@?",
    "pack": "Let's @@ my bag.",
    "pen": "This is my @@.",
    "pencil": "I have a @@.",
    "pencil case": "This is my @@.",
    "bag": "Look at my @@.",
    "for": "This is @@ you.",
    "ruler": "I have a @@.",
    "eraser": "This is an @@.",
    "this": "@@ is my pen.",
    "in": "It's @@ my bag.",
    "schoolbag": "My @@ is red.",
    "not": "It's @@ my pen.",
    "that": "@@ is your ruler.",
    "yes": "@@, it is.",
    "guess": "Can you @@?",
    "find": "I can't @@ my pencil.",
    "lost and found": "Look at the @@.",
    "bye": "@@, see you!",
    "kid": "I am a @@.",
    "care": "Take @@ of your things.",
    "take care of": "@@ your schoolbag.",
    "there": "It's @@.",
    "please": "@@ come in.",
    "back": "Come @@.",
    "come back": "Please @@.",
    "look": "@@ at the board.",
    "look at": "@@ the picture.",
    "colourful": "The rainbow is @@.",
    "world": "It's a colourful @@.",
    "hooray": "@@! We win!",
    "umbrella": "This is my @@.",
    "clothes": "I like your @@.",
    "red": "The apple is @@.",
    "pink": "The flower is @@.",
    "green": "The grass is @@.",
    "yellow": "The banana is @@.",
    "orange": "The orange is @@.",
    "blue": "The sky is @@.",
    "purple": "The grape is @@.",
    "rainbow": "Look at the @@.",
    "want": "I @@ a balloon.",
    "balloon": "I want a @@.",
    "colour": "What @@ is it?",
    "can": "I @@ see a bird.",
    "see": "I @@ a rainbow.",
    "right": "Yes, you're @@.",
    "first": "This is the @@ one.",
    "magical": "It's a @@ world.",
    "fun": "It's @@.",
    "black": "The cat is @@.",
    "so": "It's @@ big!",
    "many": "How @@ birds?",
    "picture": "Look at the @@.",
    "today": "It is @@.",
    "paint": "Let's @@ a picture.",
    "number": "What's the @@?",
    "count": "Let's @@ the birds.",
    "how": "@@ many birds?",
    "bird": "It's a @@.",
    "one": "I see @@ bird.",
    "two": "I see @@ birds.",
    "three": "I see @@ birds.",
    "four": "I see @@ birds.",
    "five": "I see @@ birds.",
    "six": "I see @@ birds.",
    "seven": "I see @@ birds.",
    "eight": "I see @@ birds.",
    "ten": "I see @@ birds.",
    "eleven": "I see @@ birds.",
    "twelve": "I see @@ birds.",
    "rope": "This is a @@.",
    "who": "@@ is she?",
    "make": "Let's @@ a knot.",
    "Chinese knot": "This is a @@.",
    "beautiful": "It's @@.",
    "only": "I have @@ one.",
    "amazing": "It's @@!",
    "show": "Let me @@ you.",
    "baby": "The bird is a @@.",
    "cheep": "The baby bird says @@.",
    "egg": "This is an @@.",
    "hungry": "The bird is @@.",
    "around": "Look @@ you.",
    "all": "@@ the birds are here.",
    "all around": "The birds fly @@.",
    "big": "It's a @@ bird.",
    "little": "It's a @@ bird.",
    "everywhere": "The birds are @@.",
    "family": "This is my @@.",
    "dad": "This is my @@.",
    "father": "This is my @@.",
    "mum": "This is my @@.",
    "mother": "This is my @@.",
    "brother": "This is my @@.",
    "sister": "This is my @@.",
    "grandpa": "This is my @@.",
    "grandfather": "This is my @@.",
    "grandma": "This is my @@.",
    "grandmother": "This is my @@.",
    "but": "He is small, @@ she is big.",
    "people": "The @@ are happy.",
    "story": "This is a @@.",
    "cap": "This is my @@.",
    "worry": "Don't @@.",
    "on": "The cap is @@ my head.",
    "come on": "@@! Let's go.",
    "photo": "Look at the @@.",
    "love": "I @@ my family.",
    "Daddy": "I love you, @@.",
    "Mummy": "I love you, @@.",
    "where": "@@ is my dad?",
    "dog": "This is my @@.",
    "box": "It's in the @@.",
    /* Welcome to school */
    "welcome": "You are @@.",
    "hi": "@@! How are you?",
    "I": "@@ am Amy.",
    "be": "I @@ Lingling.",
    "what": "@@ is your name?",
    "your": "What is @@ name?",
    "name": "What is your @@?",
    "hello": "@@! Good morning.",
    "my": "@@ name is Amy.",
    "have": "I @@ a book.",
    "a": "This is @@ pen.",
    "nice": "Have a @@ day!",
    "day": "Have a nice @@!",
    "good": "@@ morning!",
    "morning": "Good @@!",
    "Ms": "@@ Smart is my teacher.",
    "stand": "Please @@ up.",
    "stand up": "Please @@.",
    "sit": "Please @@ down.",
    "sit down": "Please @@.",
    "open": "Please @@ your book.",
    "close": "Please @@ your book.",
    "point": "Please @@ to the door.",
    "say": "Please @@ it again.",
    "read": "Please @@ this.",
    "listen": "Please @@ to me.",
    "write": "Please @@ your name.",
    /* Unit 6 My sweet home */
    "sweet": "My home is @@.",
    "home": "This is my @@.",
    "game": "Let's play a @@.",
    "room": "This is my @@.",
    "living room": "Susu is in the @@.",
    "bedroom": "This is my @@.",
    "bathroom": "This is the @@.",
    "kitchen": "Dad is in the @@.",
    "dining room": "We eat in the @@.",
    "door": "Open the @@.",
    "chair": "The cat is on the @@.",
    "think": "I @@ it is a cat.",
    "under": "The cat is @@ the bed.",
    "bed": "The cat is under the @@.",
    "toy": "This is my @@.",
    "miaow": "The cat says @@.",
    "table": "The apple is on the @@.",
    "cat": "Look at the @@.",
    "ball": "This is my @@.",
    "their": "This is @@ home.",
    "apple": "Look at the @@!",
    "share": "Let's @@ the apple.",
    "put": "@@ the ball in the box.",
    "cooking": "Mum is @@.",
    "sun": "Look at the @@.",
    "like": "I @@ the sun.",
    "run": "Let's @@!",
    "lucky": "You are @@!"
  };

  var CURRICULUM_WORDS = [];
  CURRICULUM.units.forEach(function (u) {
    u.words.forEach(function (w) { CURRICULUM_WORDS.push(w[0]); });
  });

  /* 出题单元范围：开关关闭时取全册；开启时只取勾选单元，非法/空范围回退全册 */
  var ALL_UNITS = CURRICULUM.units.map(function (u) { return u.id; });
  var UNIT_NAMES = {};
  CURRICULUM.units.forEach(function (u) { UNIT_NAMES[u.id] = u.name; });
  function scopeUnits(state) {
    var sc = state && state.unitScope;
    if (!sc || sc.mode !== 'custom') return ALL_UNITS.slice();
    var list = (sc.units || []).filter(function (u) { return ALL_UNITS.indexOf(u) >= 0; });
    return list.length ? list : ALL_UNITS.slice();
  }
  /* includeAll=false（自选单元）时排除 unit='ALL' 的跨单元通用题，
     保证选了 U6 就只练 U6 单词，不会混进 S5 的 Yes/No、pencil 等通用题。
     两参数调用（全册模式/旧存档）默认保留通用题，行为不变。 */
  function itemsInScope(items, units, includeAll) {
    var set = units || ALL_UNITS;
    var keepAll = includeAll !== false;
    return (items || []).filter(function (it) {
      if (it.unit === 'ALL') return keepAll;
      return !it.unit || set.indexOf(it.unit) >= 0;
    });
  }

  var WORD_BANK = [
    'pencil', 'ruler', 'eraser', 'pen', 'book', 'bag', 'school', 'schoolbag',
    'pencil case', 'find', 'there', 'please', 'look', 'look at', 'for', 'too',
    'red', 'green', 'blue', 'a', 'an', 'is', 'it', 'this', 'my', 'your',
    'what', "what's", "let's", "it's", "isn't", 'yes', 'no',
    'a pen', 'a book', 'a ruler', 'a pencil', 'a bag', 'an eraser',
    'is it a pencil?', 'is it a pen?', 'is it a ruler?', 'is it a book?',
    'yes, it is.', "no, it isn't.", 'my pen is green.', 'my pen is red.',
    "what's your name?", "let's play together.", 'this is my pencil case.'
  ].concat(CURRICULUM_WORDS);

  /* 变式题库：同一技能做最小差异（换词不换结构 / 换结构不换词） */
  var RAW_ITEMS = [
    { id: 'S1-01', skill: 'S1', level: 1, type: 'choice', prompt: '看一看，哪个是「铅笔」的正确拼写？', visual: 'pencil', answer: 'pencil', choices: ['pencil', 'pencl', 'penen'], explain: 'pencil 中间是 -ci-，结尾是 -il。' },
    { id: 'S1-02', skill: 'S1', level: 1, type: 'choice', prompt: '哪一个拼对了？（尺子）', visual: 'ruler', answer: 'ruler', choices: ['ruler', 'rullor', 'rulor'], explain: 'ruler = rul + er，只有一个 l。' },
    { id: 'S1-03', skill: 'S1', level: 1, type: 'choice', prompt: '「橡皮」的正确拼写是？', visual: 'eraser', answer: 'eraser', choices: ['eraser', 'erasor', 'erasar'], explain: '结尾是 -er，不是 -or 或 -ar。' },
    { id: 'S1-04', skill: 'S1', level: 2, type: 'fill', prompt: '把单词补充完整：p _ n c _ l', visual: 'pencil', answer: 'pencil', frame: 'p _ n c _ l', explain: 'pencil 有 6 个字母。' },
    { id: 'S1-05', skill: 'S1', level: 2, type: 'fill', prompt: 'I have a ______.（钢笔图）', visual: 'pen', answer: 'pen', frame: 'I have a ___.', explain: '钢笔是 pen，三个字母。' },
    { id: 'S1-06', skill: 'S1', level: 2, type: 'fill', prompt: 'This is my ______.（铅笔盒图）', visual: 'pencilcase', answer: 'pencil case', frame: 'This is my ___ ___.', explain: '两个词，中间要留一个空格。' },
    { id: 'S1-07', skill: 'S1', level: 2, type: 'fill', prompt: 'This is my ______.（书包图）', visual: 'bag', answer: 'bag', frame: 'This is my ___.', explain: '书包是 bag。' },
    { id: 'S1-08', skill: 'S1', level: 2, type: 'fill', prompt: 'Mary and I go to ______ together.（学校图）', visual: 'school', answer: 'school', frame: 'go to ___ together', explain: 'school 开头是 sch-。' },

    { id: 'S2-01', skill: 'S2', level: 2, type: 'fill', prompt: '______ your bag.（整理书包图）', visual: 'bag', answer: 'Look at', frame: '___ ___ your bag.', explain: 'look 后面接东西时要加 at。' },
    { id: 'S2-02', skill: 'S2', level: 2, type: 'fill', prompt: 'This gift is ______ you.', visual: 'gift', answer: 'for', frame: 'This gift is ___ you.', explain: '「给你」用 for you。' },
    { id: 'S2-03', skill: 'S2', level: 2, type: 'fill', prompt: 'f _ nd 发现，找到', visual: '', answer: 'find', frame: 'f _ n d', explain: '根据中文提示补全单词里缺的字母。' },
    { id: 'S2-04', skill: 'S2', level: 2, type: 'fill', prompt: 'th _ re 在那里', visual: '', answer: 'there', frame: 't h _ r e', explain: 'there 里有 here。' },
    { id: 'S2-05', skill: 'S2', level: 2, type: 'fill', prompt: 'pl _ ase 请', visual: '', answer: 'please', frame: 'p l _ a s e', explain: 'please 里是 -ea-。' },
    { id: 'S2-06', skill: 'S2', level: 2, type: 'fill', prompt: '______ your name? — My name is Amy.', visual: '', answer: "What's", frame: "___ your name?", explain: "表示「是什么」，撇号不能丢。" },
    { id: 'S2-07', skill: 'S2', level: 2, type: 'fill', prompt: '______ play together. — Great!', visual: '', answer: "Let's", frame: '___ play together.', explain: "表示「让我们」，句首要大写。" },
    { id: 'S2-08', skill: 'S2', level: 2, type: 'fill', prompt: "I'm nine. — I'm nine, ______.", visual: '', answer: 'too', frame: "I'm nine, ___.", explain: '「也」放在句尾用 too。' },
    { id: 'S2-09', skill: 'S2', level: 2, type: 'fill', prompt: 'l _ _ k 看，瞧，望', visual: '', answer: 'look', frame: 'l _ _ k', explain: 'look 中间是两个 o。' },

    { id: 'S3-01', skill: 'S3', level: 3, type: 'fill', prompt: 'Is it ______ pencil?（铅笔图）', visual: 'pencil', answer: 'a', frame: 'Is it _ pencil?', explain: '单数可数名词前要加 a。' },
    { id: 'S3-02', skill: 'S3', level: 3, type: 'choice', prompt: '哪一句问得对？', visual: 'pencil', answer: 'Is it a pencil?', choices: ['Is it a pencil?', 'It is a pencil?', 'Is it pencil?'], frame: 'Is it ___ pencil?', explain: '这是一支铅笔吗？' },
    { id: 'S3-03', skill: 'S3', level: 3, type: 'fill', prompt: '______ it a ruler?（尺子图）', visual: 'ruler', answer: 'Is', frame: '___ it a ruler?', explain: '一般疑问句用 Is 开头。' },
    { id: 'S3-04', skill: 'S3', level: 3, type: 'fill', prompt: "Is ______ your ruler? — No, it isn't.", visual: 'ruler', answer: 'this', frame: 'Is ___ your ruler?', explain: '问「这是你的……吗」用 Is this...?' },
    { id: 'S3-05', skill: 'S3', level: 3, type: 'fill', prompt: 'Is it a ______?（书图）', visual: 'book', answer: 'book', frame: 'Is it a ___?', explain: '书是 book。' },
    { id: 'S3-06', skill: 'S3', level: 3, type: 'fill', prompt: '______ it a pen?（钢笔图）', visual: 'pen', answer: 'Is', frame: '___ it a pen?', explain: '把 Is 提到句子最前面。' },

    { id: 'S4-01', skill: 'S4', level: 4, type: 'choice', prompt: '书包里是尺子。— Is it a pencil? — ______', visual: 'ruler', answer: "No, it isn't.", choices: ["No, it isn't.", 'Yes, it is.', 'No, it is.'], explain: '图上是尺子不是铅笔，所以先说 No。', transfer: true },
    { id: 'S4-02', skill: 'S4', level: 4, type: 'choice', prompt: '书包里是书。— Is it a book? — ______', visual: 'book', answer: 'Yes, it is.', choices: ['Yes, it is.', "No, it isn't.", "Yes, it isn't."], explain: '图和问句一致，就答 Yes, it is.', transfer: true },
    { id: 'S4-03', skill: 'S4', level: 4, type: 'choice', prompt: '— What is it? — Guess! — ______', visual: 'guess', answer: 'Is it a pen?', choices: ['Is it a pen?', 'It is a pen.', 'Is it pen?'], explain: '猜东西要用疑问句，注意词序。', transfer: true },
    { id: 'S4-04', skill: 'S4', level: 4, type: 'choice', prompt: '— My pen is blue. How about your pen? — ______', visual: 'pen', answer: 'My pen is red.', choices: ['My pen is red.', 'my pen is red.', 'My pen red.'], explain: '照着例句换颜色，句首要大写。', transfer: true },
    { id: 'S4-05', skill: 'S4', level: 4, type: 'choice', prompt: '— What colour is it? — ______', visual: 'red', answer: "It's red.", choices: ["It's red.", 'Its red.', "It's a red."], explain: "It's = It is，颜色前不加 a。", transfer: true },
    { id: 'S4-06', skill: 'S4', level: 4, type: 'choice', prompt: "— Is it a ruler? — No, it isn't. — ______ — Yes, it is.", visual: 'book', answer: 'Is it a book?', choices: ['Is it a book?', 'It is a book?', 'Is it book?'], explain: '再猜一次时，仍然是 Is it a ...?', transfer: true },

    { id: 'S5-01', skill: 'S5', level: 2, type: 'choice', prompt: '哪一句写得最规范？', visual: '', answer: 'Yes, it is.', choices: ['Yes, it is.', 'yes, it is.', 'Yes,itis.'], explain: '句首大写，逗号后留空格，句末有句号。' },
    { id: 'S5-02', skill: 'S5', level: 2, type: 'fill', prompt: "______, it isn't.", visual: '', answer: 'No', frame: "___, it isn't.", explain: '句子第一个字母要大写。' },
    { id: 'S5-03', skill: 'S5', level: 2, type: 'choice', prompt: '哪一句空格是对的？', visual: '', answer: "No, it isn't.", choices: ["No, it isn't.", "No,itisn't.", "No, itisn't."], explain: '逗号后有空格，it 和 isn\'t 之间也有空格。' },
    { id: 'S5-04', skill: 'S5', level: 2, type: 'choice', prompt: '哪一个缩写写对了？', visual: '', answer: "What's", choices: ["What's", 'Whats', "Whats'"], explain: '撇号放在 What 和 s 中间。' },
    { id: 'S5-05', skill: 'S5', level: 3, type: 'fill', prompt: '______ is a pen.', visual: 'pen', answer: 'This', frame: '___ is a pen.', explain: '句首字母要大写。' },

    /* 补齐错因覆盖：以下错因原先只有识别错题、没有对应的书写练习题 */
    { id: 'S2-10', skill: 'S2', level: 2, type: 'fill', prompt: '______ the picture.（看图片）', visual: '', answer: 'Look at', frame: '___ ___ the picture.', explain: '看某样东西时 look 后面要加 at。' },
    { id: 'S2-11', skill: 'S2', level: 2, type: 'fill', prompt: '______ this? — It\'s a pen.', visual: 'pen', answer: "What's", frame: '___ this?', explain: '表示「是什么」，撇号不能丢。' },
    { id: 'S4-07', skill: 'S4', level: 4, type: 'fill', prompt: '— Is it a book? — Yes, ______.', visual: 'book', answer: 'it is', frame: 'Yes, ___ ___.', explain: '图和问句一致，答语要写完整。', transfer: true },
    { id: 'S4-08', skill: 'S4', level: 4, type: 'fill', prompt: '— Is it a pencil? — No, ______.', visual: 'ruler', answer: "it isn't", frame: 'No, ___ ___.', explain: '图和问句不一致，先说 No。', transfer: true },
    { id: 'S4-09', skill: 'S4', level: 4, type: 'fill', prompt: '— What colour is it? — ______ red.', visual: 'red', answer: "It's", frame: '___ red.', explain: '回答颜色时用 It is 的缩写。', transfer: true },
    { id: 'S5-06', skill: 'S5', level: 2, type: 'fill', prompt: '______ name is Amy.', visual: '', answer: 'My', frame: '___ name is Amy.', explain: '句子第一个字母要大写。' },
    { id: 'S5-07', skill: 'S5', level: 2, type: 'fill', prompt: '______ ______ is green.', visual: '', answer: 'My pen', frame: '___ ___ is green.', explain: '两个词之间要留一个空格。' },
    { id: 'S5-08', skill: 'S5', level: 3, type: 'fill', prompt: '______ ______ a pencil?（铅笔图）', visual: 'pencil', answer: 'Is it', frame: '___ ___ a pencil?', explain: '疑问句的两个词之间要留空格。' },
    { id: 'S5-09', skill: 'S5', level: 2, type: 'fill', prompt: 'Yes, ______ ______.', visual: '', answer: 'it is', frame: 'Yes, ___ ___.', explain: '逗号后和词与词之间都要留空格。' }
  ];

  var VISUAL_LABELS = {
    pencil: '铅笔', ruler: '尺子', eraser: '橡皮', pen: '钢笔', book: '书',
    bag: '书包', school: '学校', pencilcase: '铅笔盒', gift: '礼物',
    guess: '猜一猜', red: '红色'
  };

  /* 彩色具象示意图：练习页大图与练习纸小图共用这一套 */
  function svg(body) {
    return '<svg viewBox="0 0 96 96" width="96" height="96" role="img" aria-label="题目配图">' +
      '<g stroke="#33424A" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' + body + '</g></svg>';
  }

  var VISUALS = {
    pencil: svg('<g transform="rotate(-45 48 48)">' +
      '<rect x="20" y="40" width="50" height="16" fill="#F6B93B"/>' +
      '<path d="M20 40 H14 a4 4 0 0 0 -4 4 v8 a4 4 0 0 0 4 4 h6 Z" fill="#F26D8B"/>' +
      '<rect x="24" y="40" width="4" height="16" fill="#C7CCD1"/>' +
      '<path d="M70 40 L86 48 L70 56 Z" fill="#EBC99B"/>' +
      '<path d="M80 44 L86 48 L80 52 Z" fill="#33424A" stroke="none"/>' +
      '<path d="M32 40 V56" stroke="#D99015" stroke-width="1.2" fill="none"/></g>'),
    ruler: svg('<g transform="rotate(-12 48 48)">' +
      '<rect x="10" y="36" width="76" height="24" rx="3" fill="#FFD166"/>' +
      '<path d="M18 36 V46 M27 36 V42 M36 36 V46 M45 36 V42 M54 36 V46 M63 36 V42 M72 36 V46" stroke="#9A7B1F" stroke-width="2" fill="none"/></g>'),
    eraser: svg('<g transform="rotate(-8 48 48)">' +
      '<rect x="18" y="34" width="60" height="30" rx="6" fill="#F26D8B"/>' +
      '<path d="M48 34 H72 a6 6 0 0 1 6 6 v18 a6 6 0 0 1 -6 6 H48 Z" fill="#5AB4E8"/>' +
      '<path d="M48 34 V64" stroke="#33424A" stroke-width="1.5" fill="none"/></g>'),
    pen: svg('<g transform="rotate(28 48 48)">' +
      '<rect x="42" y="12" width="12" height="50" fill="#2E86DE"/>' +
      '<rect x="42" y="14" width="12" height="6" fill="#1B4F72"/>' +
      '<rect x="42" y="28" width="12" height="3" fill="#F1C40F" stroke="none"/>' +
      '<path d="M42 62 L48 82 L54 62 Z" fill="#C7CCD1"/>' +
      '<path d="M46 74 L48 82 L50 74 Z" fill="#33424A" stroke="none"/></g>'),
    book: svg('<path d="M14 32 Q31 24 48 32 Q65 24 82 32 V72 Q65 64 48 72 Q31 64 14 72 Z" fill="#FFFFFF"/>' +
      '<path d="M14 32 Q31 24 48 32 V72 Q31 64 14 72 Z" fill="#FFF1CC"/>' +
      '<path d="M48 32 Q65 24 82 32 V72 Q65 64 48 72 Z" fill="#FFF1CC"/>' +
      '<path d="M48 32 V72" stroke="#E74C3C" stroke-width="2.5" fill="none"/>' +
      '<path d="M22 44 Q33 40 43 44 M22 52 Q33 48 43 52 M53 44 Q63 40 74 44 M53 52 Q63 48 74 52" stroke="#AEB6BF" stroke-width="1.6" fill="none"/>' +
      '<path d="M14 72 Q31 64 48 72 Q65 64 82 72 V76 Q65 68 48 76 Q31 68 14 76 Z" fill="#27AE60" stroke="none"/>'),
    bag: svg('<path d="M34 36 Q48 22 62 36" stroke="#1B4F72" stroke-width="3" fill="none"/>' +
      '<path d="M18 40 Q18 34 24 34 H72 Q78 34 78 40 V78 Q78 84 72 84 H24 Q18 84 18 78 Z" fill="#27AE60"/>' +
      '<path d="M18 62 H78 V78 Q78 84 72 84 H24 Q18 84 18 78 Z" fill="#1E8449" stroke="none"/>' +
      '<rect x="34" y="58" width="28" height="20" rx="4" fill="#F1C40F"/>' +
      '<circle cx="48" cy="68" r="2.5" fill="#1E8449" stroke="none"/>'),
    school: svg('<path d="M8 42 L48 14 L88 42 Z" fill="#E74C3C"/>' +
      '<rect x="16" y="42" width="64" height="40" fill="#F8D9A0"/>' +
      '<rect x="42" y="58" width="14" height="24" fill="#8E44AD"/>' +
      '<rect x="24" y="50" width="12" height="12" fill="#5DADE2"/>' +
      '<rect x="60" y="50" width="12" height="12" fill="#5DADE2"/>' +
      '<path d="M48 14 V6" stroke="#7F8C8D" stroke-width="2"/>' +
      '<path d="M48 6 L64 11 L48 16 Z" fill="#F1C40F" stroke="none"/>'),
    pencilcase: svg('<g transform="rotate(-6 48 48)">' +
      '<rect x="12" y="34" width="72" height="32" rx="12" fill="#8E44AD"/>' +
      '<path d="M18 38 H78" stroke="#F1C40F" stroke-width="2.5" stroke-dasharray="3 2" fill="none"/>' +
      '<rect x="60" y="42" width="10" height="8" rx="2" fill="#F1C40F" stroke="none"/></g>'),
    gift: svg('<rect x="24" y="42" width="48" height="38" rx="3" fill="#E74C3C"/>' +
      '<rect x="20" y="34" width="56" height="12" rx="2" fill="#C0392B"/>' +
      '<rect x="44" y="34" width="8" height="46" fill="#F1C40F" stroke="none"/>' +
      '<path d="M48 34 Q30 14 24 26 Q30 38 48 34 M48 34 Q66 14 72 26 Q66 38 48 34" fill="#F1C40F"/>' +
      '<circle cx="48" cy="34" r="4" fill="#F39C12"/>'),
    guess: svg('<circle cx="48" cy="42" r="25" fill="#5DADE2"/>' +
      '<circle cx="34" cy="64" r="7" fill="#5DADE2"/>' +
      '<circle cx="48" cy="72" r="4" fill="#5DADE2"/>' +
      '<text x="48" y="58" text-anchor="middle" font-size="40" font-weight="bold" fill="#FFFFFF" stroke="none">?</text>'),
    red: svg('<path d="M48 30 C32 22 20 34 22 50 C24 68 38 78 48 78 C58 78 72 68 74 50 C76 34 64 22 48 30 Z" fill="#E74C3C"/>' +
      '<path d="M48 30 Q46 20 54 16" stroke="#6E2C00" stroke-width="3" fill="none"/>' +
      '<path d="M54 22 Q64 14 70 20 Q62 28 54 22 Z" fill="#27AE60"/>' +
      '<ellipse cx="36" cy="44" rx="5" ry="8" fill="#FFFFFF" opacity="0.35" stroke="none"/>')
  };

  function normWord(s) {
    return String(s || '').trim().toLowerCase()
      .replace(/[’`]/g, "'").replace(/\s+/g, ' ')
      .replace(/[.!?]+$/, '').trim();
  }
  var WORD_BANK_NORM = WORD_BANK.map(normWord);

  function mask(s) { return s.replace(/[A-Za-z]/g, '_'); }
  function firstLetter(s) { var m = s.match(/[A-Za-z]/); return m ? m[0] : ''; }

  function makeHints(it) {
    var count = (it.answer.replace(/[^A-Za-z]/g, '') || '').length;
    return [
      '读一遍题目，想它在问什么。',
      it.visual ? '看小图找线索。' : '看括号里的中文想词。',
      '句型框：' + (it.frame || mask(it.answer)),
      '开头是 ' + firstLetter(it.answer) + '，一共 ' + count + ' 个字母。',
      '答案是 ' + it.answer + '。' + it.explain
    ];
  }

  /* 逐题标注错因：优先用显式特例（同一技能下混有不同错因），其余按技能默认归类 */
  var TAG_EXCEPTION = {
    'S1-04': 'spell.omission',
    'S2-03': 'spell.omission', 'S2-04': 'spell.omission', 'S2-05': 'spell.omission', 'S2-09': 'spell.omission',
    'S2-06': 'syntax.contraction', 'S2-07': 'syntax.contraction', 'S2-11': 'syntax.contraction',
    'S5-02': 'mechanics.capital', 'S5-05': 'mechanics.capital', 'S5-06': 'mechanics.capital',
    'S5-04': 'syntax.contraction'
  };
  var TAG_BY_SKILL = {
    S1: 'spell.substitution', S2: 'syntax.preposition', S3: 'syntax.article',
    S4: 'qa.mismatch', S5: 'mechanics.spacing'
  };
  function inferItemTag(it) {
    return TAG_EXCEPTION[it.id] || TAG_BY_SKILL[it.skill] || 'spell.substitution';
  }

  /* 错因专项题也标注来源单元，供「出题单元范围」开关统一筛选；
     书写规范（S5）是跨单元通用题，任何范围都保留。 */
  var SKILL_UNIT = { S1: 'U2', S2: 'U2', S3: 'U2', S4: 'U3', S5: 'ALL' };
  var ITEM_UNIT = {
    'S2-06': 'U1', 'S2-07': 'U1', 'S2-08': 'U1',
    'S4-04': 'U3', 'S4-05': 'U3', 'S4-09': 'U3'
  };

  var ITEMS = RAW_ITEMS.map(function (it) {
    var copy = Object.assign({}, it);
    copy.unit = ITEM_UNIT[it.id] || SKILL_UNIT[it.skill] || 'ALL';
    copy.hints = makeHints(it);
    copy.transfer = !!it.transfer;
    copy.choices = it.choices || null;
    copy.frame = it.frame || null;
    copy.tag = inferItemTag(it);
    return copy;
  });

  /* ---------- 按错因题型为教材每个必掌握单词自动生成变式题 ----------
     覆盖原则：词表里每个单词至少出现在 1 道题里；8 类错因题型都有题。
     类别 → 错因：拼写类→漏字母/拼写错误；名词→缺冠词；介词短语→缺介词；
     缩写→撇号；问答词→问答匹配；需大写词→首字母大写；多词短语→词间空格。 */
  function vowelFirst(w) { return /^[aeiou]/i.test(String(w || '')); }
  function frameFor(word) {
    /* 漏字母：保留首尾，中间挖一个字母；缩写词保留撇号，短词挖中间那个 */
    var w = String(word || '');
    var ap = w.indexOf("'");
    if (ap > 0) return w.slice(0, ap - 1) + '_' + w.slice(ap);
    if (w.length <= 2) return w.charAt(0) + '_';
    var mid = Math.floor(w.length / 2);
    return w.slice(0, mid) + '_' + w.slice(mid + 1);
  }
  function distractors(word) {
    /* 由正确词生成两个形近干扰项：换一个元音 / 换一个辅音 / 末位替换 */
    var w = String(word || ''), out = [];
    var vowels = 'aeiou', cons = 'bcdfghjklmnpqrstvwxyz';
    function swapAt(s, i, set) {
      if (i < 0 || i >= s.length || set.indexOf(s.charAt(i)) < 0) return '';
      var c = s.charAt(i), rep = set.charAt((set.indexOf(c) + 1) % set.length);
      return s.slice(0, i) + rep + s.slice(i + 1);
    }
    var v = '', c = '';
    for (var i = 1; i < w.length; i++) {
      if (!v) v = swapAt(w, i, vowels);
      if (!c) c = swapAt(w, i, cons);
    }
    if (v && v !== w) out.push(v);
    if (c && c !== w && out.indexOf(c) < 0) out.push(c);
    while (out.length < 2) out.push(w + 's');
    return out.slice(0, 2);
  }

  /* ---------- 按错因题型 + 英文例句，为教材每个必掌握单词出题 ----------
     每道题都给出完整英文句子语境，孩子根据句子和中文释义推断所缺内容，
     不再出现「补全答语：___（多少；怎样）」这类无法理解的无语境题干。 */
  function sentenceFor(word) {
    return SENTENCES[word] || 'This is @@.';
  }
  function vocabFrame(word, hole) {
    return sentenceFor(word).replace('@@', hole);
  }

  var VOCAB_ITEMS = [];
  var vocabSeq = 0;
  CURRICULUM.units.forEach(function (u) {
    u.words.forEach(function (entry) {
      var word = entry[0], zh = entry[1], cat = entry[2];
      var sid = u.id, sent = sentenceFor(word);
      function addItem(o) {
        o.id = 'V' + (++vocabSeq);
        o.skill = sid;
        o.unit = u.id;
        o.level = 1;
        o.type = o.type || 'fill';
        o.choices = o.choices || null;
        o.frame = o.frame || null;
        o.acceptable = o.acceptable || null;
        o.hints = makeHints(o);
        o.transfer = false;
        o.fromVocab = true;
        VOCAB_ITEMS.push(o);
      }
      var isPhrase = cat === 'phrase' || /\s/.test(word);
      var hasApos = word.indexOf("'") >= 0;
      var ctx = '（' + zh + '）';

      if (cat === 'n' && !isPhrase) {
        /* 名词：用不带冠词的句型挖冠词位，答案 a/an + 名词 */
        var art = vowelFirst(word) ? 'an' : 'a';
        var artSent = 'This is @@ ' + word + '.';
        addItem({ prompt: '读句子，填入合适的冠词：' + artSent.replace('@@', '___') + ctx,
          answer: art, acceptable: [art + ' ' + word], frame: artSent.replace('@@', '_'),
          explain: word + ' 前要加 ' + art + '。', tag: 'syntax.article' });
      } else if (cat === 'prep' || (isPhrase && /^(look at|come on|take care of)$/.test(word))) {
        addItem({ prompt: '读句子，填入所缺的词：' + sent.replace('@@', '___') + ctx,
          answer: word, frame: sent.replace('@@', '___'),
          explain: zh + '，注意介词。', tag: 'syntax.preposition' });
      } else if (cat === 'contr' || hasApos) {
        addItem({ prompt: '读句子，写出正确的缩写：' + sent.replace('@@', '___') + ctx,
          answer: word, frame: sent.replace('@@', '___'),
          explain: zh + '，撇号不能丢。', tag: 'syntax.contraction' });
      } else if (cat === 'qa') {
        addItem({ prompt: '读句子，填入所缺的词：' + sent.replace('@@', '___') + ctx,
          answer: word, frame: sent.replace('@@', '___'),
          explain: zh + '，要和句子意思一致。', tag: 'qa.mismatch' });
      } else if (cat === 'capital') {
        addItem({ prompt: '读句子，写出首字母大写的词：' + sent.replace('@@', '___') + ctx,
          answer: word, frame: sent.replace('@@', '___'),
          explain: zh + '，首字母要大写。', tag: 'mechanics.capital' });
      } else if (isPhrase) {
        addItem({ prompt: '读句子，补全短语（注意空格）：' + sent.replace('@@', '___') + ctx,
          answer: word, frame: sent.replace('@@', '___'),
          explain: zh + '，词与词之间要留空格。', tag: 'mechanics.spacing' });
      } else if (cat === 'num' || /^[a-z]{1,3}$/.test(word)) {
        addItem({ type: 'choice', prompt: '读句子，选出正确的词：' + sent.replace('@@', '___') + ctx,
          answer: word, choices: [word].concat(distractors(word)), frame: sent.replace('@@', '___'),
          explain: word + ' 是「' + zh + '」。', tag: 'spell.substitution' });
      } else {
        addItem({ prompt: '读句子，补全单词：' + sent.replace('@@', frameFor(word)) + ctx,
          answer: word, frame: sent.replace('@@', frameFor(word)),
          explain: word + ' 是「' + zh + '」。', tag: 'spell.omission' });
      }

      /* 每个单词再补一道形近拼写选择题，也放在句子语境里辨析 */
      if (!isPhrase && word.length >= 2) {
        addItem({ type: 'choice', prompt: '读句子，选出正确的拼写：' + sent.replace('@@', '___') + ctx,
          answer: word, choices: [word].concat(distractors(word)), frame: sent.replace('@@', '___'),
          explain: word + ' 是「' + zh + '」。', tag: 'spell.substitution' });
      }
    });
  });
  ITEMS = ITEMS.concat(VOCAB_ITEMS);

  return {
    UNIT: UNIT,
    SKILLS: SKILLS,
    ERROR_TAGS: ERROR_TAGS,
    SEED_MISTAKES: SEED_MISTAKES,
    OCR_EXCLUDED: OCR_EXCLUDED,
    WORD_BANK: WORD_BANK,
    ITEMS: ITEMS,
    SENTENCES: SENTENCES,
    CURRICULUM: CURRICULUM,
    CURRICULUM_WORDS: CURRICULUM_WORDS,
    ALL_UNITS: ALL_UNITS,
    UNIT_NAMES: UNIT_NAMES,
    scopeUnits: scopeUnits,
    itemsInScope: itemsInScope,
    ITEMS_BY_UNIT: function (unit) { return ITEMS.filter(function (i) { return i.unit === unit; }); },
    VISUALS: VISUALS,
    VISUAL_LABELS: VISUAL_LABELS,
    normWord: normWord,
    inWordBank: function (s) { return WORD_BANK_NORM.indexOf(normWord(s)) >= 0; },
    skillById: function (id) { return SKILLS.find(function (s) { return s.id === id; }); },
    tagById: function (id) { return ERROR_TAGS.find(function (t) { return t.id === id; }); },
    itemById: function (id) { return ITEMS.find(function (i) { return i.id === id; }); },
    itemsBySkill: function (id) { return ITEMS.filter(function (i) { return i.skill === id; }); },
    itemsByTag: function (tag) { return ITEMS.filter(function (i) { return i.tag === tag; }); },
    inferItemTag: inferItemTag
  };
})();
