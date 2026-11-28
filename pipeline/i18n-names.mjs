// 省 / 地级 / 县级地名的多语言译名（供 96-i18n.mjs 调用）。
//   拉丁字母语言（en / es / fr）：汉语拼音（GB/T 16159 连写、隔音符号），去掉「省 / 市 / 区 / 县 / 自治州」等通名；
//     少数民族地区的地级名用国务院公布 / 新华社惯用的英文拼写（Hohhot、Urumqi、Lhasa…）。
//   俄文：拼音按巴拉第（Palladius）系统转写成西里尔字母，少数常用惯译（Пекин、Харбин…）。
//   韩文：按国立国语院《外来语标记法》中文音节对照表转写；省级名后加「성 / 시 / 자치구」。
//   日文：汉字写法（OpenCC 简→日文新字体），保留通名。繁体：OpenCC 简→繁，保留通名。
//   多音字地名以 POLY 表为准（pinyin-pro 会读错的）。
import { pinyin } from 'pinyin-pro';
import OpenCC from 'opencc-js';

// 多音字 / 特殊读音（整个专名部分的拼音音节）
export const POLY = {
  陕西: 'shaan xi', 康巴什: 'kang ba shi', 克什克腾: 'ke shi ke teng', 乌什: 'wu shi', 阿图什: 'a tu shi', 塔什库尔干: 'ta shi ku er gan',
  巴里坤: 'ba li kun', 木垒: 'mu lei', 察布查尔: 'cha bu cha er', 和布克赛尔: 'he bu ke sai er', 梅里斯: 'mei li si', 管城: 'guan cheng',
  顺河: 'shun he', 瀍河: 'chan he', 万柏林: 'wan bai lin', 金林: 'jin lin', 北林: 'bei lin', 碑林: 'bei lin', 清新: 'qing xin', 芒: 'mang',
  昌都: 'chang du', 襄都: 'xiang du', 信都: 'xin du', 望都: 'wang du', 尧都: 'yao du', 商都: 'shang du', 昆都仑: 'kun du lun', 盐都: 'yan du',
  江都: 'jiang du', 莲都: 'lian du', 宁都: 'ning du', 于都: 'yu du', 都昌: 'du chang', 殷都: 'yin du', 魏都: 'wei du', 宜都: 'yi du',
  曾都: 'zeng du', 花都: 'hua du', 新都: 'xin du', 丰都: 'feng du', 都安: 'du an', 都匀: 'du yun', 三都: 'san du', 武都: 'wu du',
  秦都: 'qin du', 都兰: 'du lan', 闵行: 'min hang', 六合: 'lu he', 蚌山: 'beng shan', 调兵山: 'diao bing shan', 大箐山: 'da qing shan',
  民乐: 'min le', 博尔塔拉: 'bo er ta la', 巴音郭楞: 'ba yin guo leng', 克孜勒苏: 'ke zi le su', 伊犁: 'yi li', 喀什: 'ka shi',
  江北: 'jiang bei', 渝北: 'yu bei', 海西: 'hai xi',
  乐亭: 'lao ting', 涡阳: 'guo yang', 黄陂: 'huang pi', 歙: 'she', 筠连: 'jun lian', 洪洞: 'hong tong', 乐清: 'yue qing',
  单: 'shan', 蔚: 'yu', 浚: 'xun', 珲春: 'hun chun', 大埔: 'da bu', 什邡: 'shi fang', 冠: 'guan', 叶: 'ye', 召陵: 'shao ling',
  陕州: 'shan zhou', 渑池: 'mian chi', 茌平: 'chi ping', 临朐: 'lin qu', 莒: 'ju', 莒南: 'ju nan', 费: 'fei', 句容: 'ju rong',
  尉犁: 'yu li', 尉氏: 'wei shi', 牟平: 'mu ping', 中牟: 'zhong mou', 郫都: 'pi du', 阆中: 'lang zhong', 覃塘: 'qin tang', 岑溪: 'cen xi',
  荥阳: 'xing yang', 荥经: 'ying jing', 沭阳: 'shu yang', 黟: 'yi', 鄱阳: 'po yang', 嵊州: 'sheng zhou', 鄞州: 'yin zhou',
  番禺: 'pan yu', 蠡: 'li', 无棣: 'wu di', 郯城: 'tan cheng', 鄄城: 'juan cheng', 郓城: 'yun cheng', 泌阳: 'bi yang', 柘城: 'zhe cheng',
  繁峙: 'fan shi', 隰: 'xi', 盂: 'yu', 亳州: 'bo zhou', 砀山: 'dang shan', 埇桥: 'yong qiao', 濉溪: 'sui xi', 乌恰: 'wu qia',
  且末: 'qie mo', 伽师: 'jia shi', 叶城: 'ye cheng', 穆棱: 'mu ling', 桦甸: 'hua dian', 洮南: 'tao nan', 秭归: 'zi gui', 郧阳: 'yun yang',
  郧西: 'yun xi', 浠水: 'xi shui', 蕲春: 'qi chun', 汨罗: 'mi luo', 澧: 'li', 溆浦: 'xu pu', 会同: 'hui tong', 会理: 'hui li',
  会泽: 'hui ze', 会宁: 'hui ning', 会东: 'hui dong', 会昌: 'hui chang', 祁阳: 'qi yang', 耒阳: 'lei yang', 醴陵: 'li ling',
  渌口: 'lu kou', 长子: 'zhang zi', 东阿: 'dong e', 莎车: 'sha che', 铅山: 'yan shan', 六安: 'lu an', 蚌埠: 'beng bu',
  丽水: 'li shui', 大冶: 'da ye', 华阴: 'hua yin', 华容: 'hua rong', 华州: 'hua zhou', 犍为: 'qian wei', 枞阳: 'zong yang',
  柞水: 'zha shui', 盱眙: 'xu yi', 厦门: 'xia men', 重庆: 'chong qing', 长沙: 'chang sha', 朝阳: 'chao yang', 台州: 'tai zhou',
  天台: 'tian tai', 台山: 'tai shan', 台江: 'tai jiang', 乐都: 'le du', 乐至: 'le zhi', 乐山: 'le shan', 长垣: 'chang yuan',
  解放: 'jie fang', 阿城: 'a cheng', 阿坝: 'a ba', 曲阜: 'qu fu', 曲沃: 'qu wo', 曲靖: 'qu jing', 曲周: 'qu zhou', 都江堰: 'du jiang yan',
  绿春: 'lü chun', 吕梁: 'lü liang', 沈丘: 'shen qiu', 宿迁: 'su qian', 宿州: 'su zhou', 宿松: 'su song', 宿城: 'su cheng', 宿豫: 'su yu',
  埔里: 'pu li', 黄埔: 'huang pu', 大城: 'da cheng', 洪雅: 'hong ya', 邛崃: 'qiong lai', 喀喇沁: 'ka la qin', 喀喇沁左翼: 'ka la qin zuo yi',
};
// 地级及以上：惯用 / 官方英文拼写（不随拼音规则）
const EN = {
  北京市: 'Beijing', 天津市: 'Tianjin', 上海市: 'Shanghai', 重庆市: 'Chongqing', 河北省: 'Hebei', 山西省: 'Shanxi', 陕西省: 'Shaanxi',
  内蒙古自治区: 'Inner Mongolia', 辽宁省: 'Liaoning', 吉林省: 'Jilin', 黑龙江省: 'Heilongjiang', 江苏省: 'Jiangsu', 浙江省: 'Zhejiang',
  安徽省: 'Anhui', 福建省: 'Fujian', 江西省: 'Jiangxi', 山东省: 'Shandong', 河南省: 'Henan', 湖北省: 'Hubei', 湖南省: 'Hunan',
  广东省: 'Guangdong', 广西壮族自治区: 'Guangxi', 海南省: 'Hainan', 四川省: 'Sichuan', 贵州省: 'Guizhou', 云南省: 'Yunnan',
  西藏自治区: 'Xizang', 甘肃省: 'Gansu', 青海省: 'Qinghai', 宁夏回族自治区: 'Ningxia', 新疆维吾尔自治区: 'Xinjiang',
  台湾省: 'Taiwan Province', 香港特别行政区: 'Hong Kong SAR', 澳门特别行政区: 'Macao SAR',
  呼和浩特市: 'Hohhot', 鄂尔多斯市: 'Ordos', 呼伦贝尔市: 'Hulunbuir', 巴彦淖尔市: 'Bayannur', 乌兰察布市: 'Ulanqab', 兴安盟: 'Hinggan',
  锡林郭勒盟: 'Xilingol', 阿拉善盟: 'Alxa', 乌鲁木齐市: 'Urumqi', 克拉玛依市: 'Karamay', 吐鲁番市: 'Turpan', 喀什地区: 'Kashgar',
  和田地区: 'Hotan', 阿克苏地区: 'Aksu', 阿勒泰地区: 'Altay', 塔城地区: 'Tacheng', 伊犁哈萨克自治州: 'Ili', 博尔塔拉蒙古自治州: 'Bortala',
  巴音郭楞蒙古自治州: 'Bayingolin', 克孜勒苏柯尔克孜自治州: 'Kizilsu', 昌吉回族自治州: 'Changji', 拉萨市: 'Lhasa', 日喀则市: 'Shigatse',
  昌都市: 'Qamdo', 林芝市: 'Nyingchi', 山南市: 'Shannan', 那曲市: 'Nagqu', 阿里地区: 'Ngari', 哈尔滨市: 'Harbin', 齐齐哈尔市: 'Qiqihar',
  西安市: "Xi'an", 香港: 'Hong Kong', 澳门: 'Macao', 大兴安岭地区: 'Da Hinggan Ling', 延边朝鲜族自治州: 'Yanbian', 喀什市: 'Kashgar',
  和田市: 'Hotan', 阿克苏市: 'Aksu', 阿勒泰市: 'Altay', 伊宁市: 'Yining', 库尔勒市: 'Korla', 阿图什市: 'Artux', 博乐市: 'Bole',
};
const ES = { 内蒙古自治区: 'Mongolia Interior', 台湾省: 'Provincia de Taiwán', 香港特别行政区: 'RAE de Hong Kong', 澳门特别行政区: 'RAE de Macao' };
const FR = { 内蒙古自治区: 'Mongolie-Intérieure', 台湾省: 'Province de Taïwan', 香港特别行政区: 'RAS de Hong Kong', 澳门特别行政区: 'RAS de Macao' };
const RU = {
  北京市: 'Пекин', 哈尔滨市: 'Харбин', 内蒙古自治区: 'Внутренняя Монголия', 台湾省: 'провинция Тайвань', 香港特别行政区: 'САР Сянган (Гонконг)',
  澳门特别行政区: 'САР Аомэнь (Макао)', 乌鲁木齐市: 'Урумчи', 喀什地区: 'Кашгар', 喀什市: 'Кашгар', 拉萨市: 'Лхаса', 呼和浩特市: 'Хух-Хото',
  南京市: 'Нанкин', 西藏自治区: 'Сицзан', 和田地区: 'Хотан', 吐鲁番市: 'Турфан', 日喀则市: 'Шигадзе', 陕西省: 'Шэньси', 山西省: 'Шаньси',
};
const KO_PROV_SUFFIX = { 省: '성', 自治区: ' 자치구', 市: '시', 特别行政区: ' 특별행정구' };
const KO = { 台湾省: '타이완성', 香港特别行政区: '홍콩 특별행정구', 澳门特别行政区: '마카오 특별행정구', 内蒙古自治区: '내몽골 자치구', 内蒙古: '내몽골', 西藏自治区: '시짱 자치구', 陕西省: '산시성(陝西)', 山西省: '산시성(山西)', 陕西: '산시(陝西)', 山西: '산시(山西)' };

const ETHNIC = '蒙古|回|藏|维吾尔|苗|彝|壮|布依|朝鲜|满|侗|瑶|白|土家|哈尼|哈萨克|傣|黎|傈僳|佤|畲|高山|拉祜|水|东乡|纳西|景颇|柯尔克孜|土|达斡尔|仫佬|羌|布朗|撒拉|毛南|仡佬|锡伯|阿昌|普米|塔吉克|怒|乌孜别克|俄罗斯|鄂温克|德昂|保安|裕固|京|塔塔尔|独龙|鄂伦春|赫哲|门巴|珞巴|基诺|各';
const ETH_RE = new RegExp(`((?:(?:${ETHNIC})族?)+)自治(州|县|旗)$`); // 博尔塔拉蒙古自治州：族字可省
const ETH_DIST = new RegExp(`((?:${ETHNIC})族)区$`); // 管城回族区、梅里斯达斡尔族区译名（供 96-i18n.mjs 调用）。
// 专名 + 通名
export function splitName(name) {
  let m;
  if ((m = /（原(.+?)(区|县)）$/.exec(name))) return { base: m[1], kind: m[2] }; // 两江新区（原江北区）
  if ((m = /^(.+?)(?:蒙古族藏族自治州)?直辖$/.exec(name))) return { base: m[1], kind: '' };
  if ((m = ETH_DIST.exec(name)) && name.length > m[0].length) return { base: name.slice(0, -m[0].length), kind: '区' };
  if ((m = /^(.+?)(特别行政区|自治区)$/.exec(name))) { let b = m[1].replace(/(壮族|回族|维吾尔)$/, ''); return { base: b, kind: m[2] }; }
  if ((m = ETH_RE.exec(name))) {
    if (name.length > m[0].length) return { base: name.slice(0, -m[0].length), kind: '自治' + m[2] };
    return { base: name.replace(/族自治(州|县|旗)$/, ''), kind: '自治' + m[2] }; // 鄂温克族自治旗 → 鄂温克
  }
  if ((m = /^(.+?)(自治县|自治旗|自治州|地区|林区|特区|新区|矿区|省|市|区|县|旗|盟)$/.exec(name)) && m[1].length >= 2) return { base: m[1], kind: m[2] };
  if (m && m[1].length === 1) return { base: m[1], kind: m[2], short: true };
  return { base: name, kind: '' };
}
function syllables(base) {
  if (POLY[base]) return POLY[base].split(' ');
  // 逐段匹配多音字表里的子串（如「乐亭」出现在更长的名字里）
  for (const k of Object.keys(POLY).sort((a, b) => b.length - a.length)) {
    const i = base.indexOf(k);
    if (i >= 0 && k.length >= 2) return [...(i ? syllables(base.slice(0, i)) : []), ...POLY[k].split(' '), ...(i + k.length < base.length ? syllables(base.slice(i + k.length)) : [])];
  }
  return pinyin(base, { toneType: 'none', type: 'array' }).map((s) => s.replace(/v/g, 'ü'));
}
// GB/T 16159：音节连写，a / o / e 开头的音节前加隔音符号；首字母大写
function joinPinyin(syl) {
  let s = '';
  syl.forEach((x, i) => { s += (i && /^[aoe]/.test(x) ? "'" : '') + x; });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const KIND_EN = { 区: 'District', 县: 'County', 市: 'City', 旗: 'Banner' };
const KIND_ES = { 区: 'distrito', 县: 'condado', 市: 'ciudad', 旗: 'bandera' };
const KIND_FR = { 区: 'district', 县: 'xian', 市: 'ville', 旗: 'bannière' };
const KIND_RU = { 区: 'район', 县: 'уезд', 市: 'город', 旗: 'хошун' };
const KIND_KO = { 区: '구', 县: '현', 市: '시', 旗: '기' };

// ---- 巴拉第转写 ----
const RU_INIT = { b: 'б', p: 'п', m: 'м', f: 'ф', d: 'д', t: 'т', n: 'н', l: 'л', g: 'г', k: 'к', h: 'х', j: 'цз', q: 'ц', x: 'с', zh: 'чж', ch: 'ч', sh: 'ш', r: 'ж', z: 'цз', c: 'ц', s: 'с' };
const RU_FIN = { a: 'а', o: 'о', e: 'э', ai: 'ай', ei: 'эй', ao: 'ао', ou: 'оу', an: 'ань', en: 'энь', ang: 'ан', eng: 'эн', ong: 'ун', er: 'эр', i: 'и', ia: 'я', ie: 'е', iao: 'яо', iu: 'ю', ian: 'янь', in: 'инь', iang: 'ян', ing: 'ин', iong: 'юн', u: 'у', ua: 'уа', uo: 'о', uai: 'уай', ui: 'уй', uan: 'уань', un: 'унь', uang: 'уан', ü: 'юй', üe: 'юэ', üan: 'юань', ün: 'юнь' };
const RU_ZERO = { a: 'а', ai: 'ай', an: 'ань', ang: 'ан', ao: 'ао', e: 'э', ei: 'эй', en: 'энь', eng: 'эн', er: 'эр', o: 'о', ou: 'оу', ya: 'я', yan: 'янь', yang: 'ян', yao: 'яо', ye: 'е', yi: 'и', yin: 'инь', ying: 'ин', yong: 'юн', you: 'ю', yu: 'юй', yue: 'юэ', yuan: 'юань', yun: 'юнь', wa: 'ва', wai: 'вай', wan: 'вань', wang: 'ван', wei: 'вэй', wen: 'вэнь', weng: 'вэн', wo: 'во', wu: 'у' };
function parse(s) {
  const m = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])?(.*)$/.exec(s);
  let [, ini = '', fin] = m;
  if ('jqx'.includes(ini) && ini && /^u/.test(fin)) fin = 'ü' + fin.slice(1);
  if (fin === 'ue') fin = 'üe';
  return { ini, fin };
}
function ruSyl(s) {
  if (!s) return '';
  if (RU_ZERO[s]) return RU_ZERO[s];
  const { ini, fin } = parse(s);
  if (fin === 'i' && ['zh', 'ch', 'sh', 'r'].includes(ini)) return RU_INIT[ini] + 'и';
  if (fin === 'i' && ['z', 'c', 's'].includes(ini)) return RU_INIT[ini] + 'ы';
  if (fin === 'e' && ini) return RU_INIT[ini] + 'э';
  if (fin === 'uo' && ini) return RU_INIT[ini] + 'о';
  const F = RU_FIN[fin];
  return F == null ? s : (RU_INIT[ini] || '') + F;
}
function toRu(syl) {
  let out = '';
  syl.forEach((x) => { out += ruSyl(x); }); // 延安 Яньань、西安 Сиань：不加分隔符
  return out.charAt(0).toUpperCase() + out.slice(1);
}
// ---- 韩文转写（外来语标记法·中文）----
const KO_INIT = { '': 'ㅇ', b: 'ㅂ', p: 'ㅍ', m: 'ㅁ', f: 'ㅍ', d: 'ㄷ', t: 'ㅌ', n: 'ㄴ', l: 'ㄹ', g: 'ㄱ', k: 'ㅋ', h: 'ㅎ', j: 'ㅈ', q: 'ㅊ', x: 'ㅅ', zh: 'ㅈ', ch: 'ㅊ', sh: 'ㅅ', r: 'ㄹ', z: 'ㅉ', c: 'ㅊ', s: 'ㅆ' };
// 韵母 → [中声, 终声] 序列（可多个音节）
const KO_FIN = {
  a: [['ㅏ']], o: [['ㅗ']], e: [['ㅓ']], ai: [['ㅏ'], ['ㅣ', '', 'ㅇ']], ei: [['ㅔ'], ['ㅣ', '', 'ㅇ']], ao: [['ㅏ'], ['ㅗ', '', 'ㅇ']],
  ou: [['ㅓ'], ['ㅜ', '', 'ㅇ']], an: [['ㅏ', 'ㄴ']], en: [['ㅓ', 'ㄴ']], ang: [['ㅏ', 'ㅇ']], eng: [['ㅓ', 'ㅇ']], ong: [['ㅜ', 'ㅇ']],
  er: [['ㅓ', 'ㄹ']], i: [['ㅣ']], ia: [['ㅑ']], ie: [['ㅖ']], iao: [['ㅑ'], ['ㅗ', '', 'ㅇ']], iu: [['ㅠ']], ian: [['ㅖ', 'ㄴ']],
  in: [['ㅣ', 'ㄴ']], iang: [['ㅑ', 'ㅇ']], ing: [['ㅣ', 'ㅇ']], iong: [['ㅠ', 'ㅇ']], u: [['ㅜ']], ua: [['ㅘ']], uo: [['ㅝ']],
  uai: [['ㅘ'], ['ㅣ', '', 'ㅇ']], ui: [['ㅞ'], ['ㅣ', '', 'ㅇ']], uen: [['ㅝ', 'ㄴ']], uan: [['ㅘ', 'ㄴ']], un: [['ㅜ', 'ㄴ']], uang: [['ㅘ', 'ㅇ']],
  ü: [['ㅟ']], üe: [['ㅞ']], üan: [['ㅟ'], ['ㅏ', 'ㄴ', 'ㅇ']], ün: [['ㅟ', 'ㄴ']],
};
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ'];
const compose = (c, v, f = '') => String.fromCharCode(0xac00 + (CHO.indexOf(c) * 21 + JUNG.indexOf(v)) * 28 + JONG.indexOf(f));
const KO_ZERO = { yi: 'i', ya: 'ia', ye: 'ie', yao: 'iao', you: 'iu', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing', yong: 'iong', yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün', wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'ui', wan: 'uan', wen: 'uen', wang: 'uang', weng: 'ong' };
function koSyl(s) {
  let ini, fin;
  if (KO_ZERO[s]) { ini = ''; fin = KO_ZERO[s]; } else ({ ini, fin } = parse(s));
  if (s === 'weng') return '웡';
  // zhi chi shi ri zi ci si：ㅡ
  if (fin === 'i' && ['zh', 'ch', 'sh', 'r', 'z', 'c', 's'].includes(ini)) return compose(KO_INIT[ini], 'ㅡ');
  let parts = KO_FIN[fin];
  if (!parts) return s;
  parts = parts.map((p) => [...p]);
  // ㅈ ㅊ ㅉ ㅅ ㅆ 之后的 ㅑ ㅕ ㅖ ㅛ ㅠ 单元音化（ㅅ ㅆ 除外：xia 샤）
  if (['j', 'q', 'zh', 'ch', 'z', 'c'].includes(ini)) parts[0][0] = { ㅑ: 'ㅏ', ㅖ: 'ㅔ', ㅠ: 'ㅜ' }[parts[0][0]] || parts[0][0];
  if (['j', 'q', 'x'].includes(ini) && fin === 'ian') parts[0][0] = ini === 'x' ? 'ㅖ' : 'ㅔ';
  // 声母 ㄹ 等在词首不变（外来语不适用头音法则）
  let out = compose(KO_INIT[ini] || 'ㅇ', parts[0][0], parts[0][1] || '');
  for (const p of parts.slice(1)) out += compose(p[2] || 'ㅇ', p[0], p[1] || '');
  return out;
}
const toKo = (syl) => syl.map(koSyl).join('');

const t2 = OpenCC.Converter({ from: 'cn', to: 'tw' });
const jp = OpenCC.Converter({ from: 'cn', to: 'jp' });

// names: [{name, level:'prov'|'city'|'county'}] → { en:{}, es:{}, fr:{}, ru:{}, ko:{}, ja:{}, 'zh-Hant':{} }
export function buildNames(list) {
  const out = { en: {}, es: {}, fr: {}, ru: {}, ko: {}, ja: {}, 'zh-Hant': {} };
  const report = [];
  for (const { name, level } of list) {
    if (out.en[name]) continue;
    out.ja[name] = jp(name); out['zh-Hant'][name] = t2(name);
    const { base, kind, short } = splitName(name);
    const syl = syllables(base);
    const py = joinPinyin(syl);
    report.push(`${name}\t${level}\t${py}`);
    const withKind = (map) => (short && map[kind] ? true : false);
    // 拉丁
    let en = EN[name] || py, es = ES[name] || EN[name] || py, fr = FR[name] || EN[name] || py;
    if (!EN[name] && withKind(KIND_EN)) { en = `${py} ${KIND_EN[kind]}`; es = `${KIND_ES[kind].replace(/^./, (c) => c.toUpperCase())} de ${py}`; fr = `${KIND_FR[kind].replace(/^./, (c) => c.toUpperCase())} de ${py}`; }
    if (level === 'prov' && !EN[name]) en = py;
    out.en[name] = en; out.es[name] = es; out.fr[name] = fr;
    let ru = RU[name] || toRu(syl);
    if (!RU[name] && withKind(KIND_RU)) ru = `${toRu(syl)} (${KIND_RU[kind]})`;
    out.ru[name] = ru;
    let ko = KO[name];
    if (!ko) {
      ko = name === '香港' ? '홍콩' : name === '澳门' ? '마카오' : toKo(syl);
      if (level === 'prov') ko += KO_PROV_SUFFIX[kind] || '';
      else if (withKind(KIND_KO)) ko += KIND_KO[kind];
    }
    out.ko[name] = ko;
  }
  return { names: out, report };
}
