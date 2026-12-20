import type { ManagerEntity, TacticalStyle } from '../engine/types';

function mgr(
  id: string,
  name: string,
  nationality: string,
  age: number,
  reputation: number,
  tacticalStyle: TacticalStyle,
  preferredFormation: string,
  youthTrust: number,
  strictness: number,
  currentClubId: string | null,
  formerClubIds: string[] = [],
): ManagerEntity {
  return {
    id,
    name,
    nationality,
    age,
    reputation,
    tacticalStyle,
    preferredFormation,
    youthTrust,
    strictness,
    currentClubId,
    trustInPlayer: 50,
    seasonsWorkedTogether: 0,
    relationshipTag: '中立',
    formerClubIds,
    workedWithPlayer: false,
  };
}

export const MANAGERS: ManagerEntity[] = [
  // ==================== Superclub & Top-Tier Active Managers ====================
  mgr('mgr_guardiola', '佩普·瓜迪奥拉', 'ESP', 54, 98, 'tiki_taka', '4-3-3', 76, 86, 'mci', ['fcb', 'fcb_m']),
  mgr('mgr_ancelotti', '卡洛·安切洛蒂', 'ITA', 65, 97, 'balanced', '4-3-3', 58, 48, 'rma', ['acm', 'che', 'psg', 'fcb_m', 'eve', 'nap']),
  mgr('mgr_klopp', '尤尔根·克洛普', 'GER', 57, 96, 'gegenpress', '4-3-3', 82, 74, null, ['mai', 'bvb', 'liv']),
  mgr('mgr_slot', '阿尔内·斯洛特', 'NED', 46, 87, 'gegenpress', '4-2-3-1', 78, 70, 'liv', ['az', 'fey']),
  mgr('mgr_arteta', '米克尔·阿尔特塔', 'ESP', 43, 89, 'tiki_taka', '4-3-3', 80, 88, 'ars', []),
  mgr('mgr_xabi_alonso', '哈维·阿隆索', 'ESP', 43, 90, 'tiki_taka', '3-4-2-1', 78, 76, 'b04', []),
  mgr('mgr_flick', '汉斯-迪特·弗里克', 'GER', 60, 91, 'gegenpress', '4-2-3-1', 84, 78, 'fcb', ['fcb_m']),
  mgr('mgr_enrique', '路易斯·恩里克', 'ESP', 54, 92, 'tiki_taka', '4-3-3', 82, 85, 'psg', ['rom', 'cel', 'fcb']),
  mgr('mgr_s_inzaghi', '西蒙尼·因扎吉', 'ITA', 49, 90, 'counter_attack', '3-5-2', 66, 72, 'int', ['laz']),
  mgr('mgr_simeone', '迭戈·西蒙尼', 'ARG', 55, 93, 'catenaccio', '4-4-2', 60, 92, 'atm', []),
  mgr('mgr_mourinho', '若泽·穆里尼奥', 'POR', 62, 92, 'counter_attack', '4-2-3-1', 48, 90, 'fen', ['fcp', 'che', 'int', 'rma', 'mun', 'tot', 'rom']),
  mgr('mgr_conte', '安东尼奥·孔蒂', 'ITA', 55, 91, 'catenaccio', '3-5-2', 52, 94, 'nap', ['juv', 'che', 'int', 'tot']),
  mgr('mgr_tuchel', '托马斯·图赫尔', 'GER', 51, 90, 'balanced', '3-4-2-1', 64, 84, null, ['mai', 'bvb', 'psg', 'che', 'fcb_m']),
  mgr('mgr_emery', '乌奈·埃梅里', 'ESP', 53, 88, 'counter_attack', '4-2-3-1', 62, 82, 'avl', ['val', 'sev', 'psg', 'ars', 'vil']),
  mgr('mgr_gasperini', '吉安·皮埃罗·加斯佩里尼', 'ITA', 67, 87, 'gegenpress', '3-4-2-1', 76, 86, 'ata', ['gen', 'int', 'pal']),
  mgr('mgr_nagelsmann', '尤利安·纳格尔斯曼', 'GER', 37, 88, 'gegenpress', '4-2-3-1', 80, 74, null, ['hof', 'rbl', 'fcb_m']),
  mgr('mgr_amorim', '鲁本·阿莫林', 'POR', 40, 84, 'gegenpress', '3-4-2-1', 82, 80, 'mun', ['bra_p', 'scp']),
  mgr('mgr_de_zerbi', '罗伯托·德泽尔比', 'ITA', 45, 83, 'tiki_taka', '4-2-3-1', 80, 82, 'om', ['sas', 'bha']),
  mgr('mgr_pochettino', '毛里西奥·波切蒂诺', 'ARG', 53, 86, 'gegenpress', '4-2-3-1', 78, 76, null, ['esp_c', 'sou', 'tot', 'psg', 'che']),
  mgr('mgr_kompany', '文森特·孔帕尼', 'BEL', 39, 82, 'tiki_taka', '4-2-3-1', 74, 76, 'fcb_m', ['and', 'bur']),

  // ==================== Premier League Managers ====================
  mgr('mgr_maresca', '恩佐·马雷斯卡', 'ITA', 45, 80, 'tiki_taka', '4-2-3-1', 82, 74, 'che', ['lei']),
  mgr('mgr_postecoglou', '安格·波斯特科格鲁', 'AUS', 59, 80, 'gegenpress', '4-3-3', 74, 70, 'tot', ['yfm', 'cel_s']),
  mgr('mgr_howe', '埃迪·豪', 'ENG', 47, 82, 'gegenpress', '4-3-3', 70, 78, 'new', ['bou', 'bur']),
  mgr('mgr_hurzeler', '法比安·许尔策勒', 'GER', 32, 75, 'gegenpress', '3-4-3', 84, 72, 'bha', ['stp']),
  mgr('mgr_potter', '格雷厄姆·波特', 'ENG', 49, 77, 'tiki_taka', '3-4-2-1', 76, 62, 'whu', ['swa', 'bha', 'che']),
  mgr('mgr_nuno', '努诺·埃斯皮里托·桑托', 'POR', 51, 79, 'counter_attack', '4-2-3-1', 64, 78, 'nfo', ['val', 'fcp', 'wol', 'tot', 'itt']),
  mgr('mgr_marco_silva', '马尔科·席尔瓦', 'POR', 47, 78, 'wing_play', '4-2-3-1', 68, 74, 'ful', ['scp', 'wat', 'eve']),
  mgr('mgr_frank', '托马斯·弗兰克', 'DEN', 51, 79, 'balanced', '4-3-3', 78, 70, 'bre', []),
  mgr('mgr_iraola', '安多尼·伊劳拉', 'ESP', 42, 79, 'gegenpress', '4-2-3-1', 76, 76, 'bou', ['ray']),
  mgr('mgr_glasner', '奥利弗·格拉斯纳', 'AUT', 50, 80, 'counter_attack', '3-4-2-1', 70, 76, 'cry', ['wol_g', 'sge']),
  mgr('mgr_moyes', '大卫·莫耶斯', 'SCO', 62, 80, 'wing_play', '4-2-3-1', 62, 80, 'eve', ['pne', 'mun', 'rso', 'sun', 'whu']),

  // ==================== La Liga Managers ====================
  mgr('mgr_valverde', '埃内斯托·巴尔韦德', 'ESP', 61, 84, 'balanced', '4-2-3-1', 78, 74, 'ath', ['val', 'fcb']),
  mgr('mgr_alguacil', '伊马诺尔·阿尔瓜西尔', 'ESP', 53, 81, 'tiki_taka', '4-3-3', 86, 76, 'rso', []),
  mgr('mgr_marcelino', '马塞利诺', 'ESP', 59, 82, 'counter_attack', '4-4-2', 66, 82, 'vil', ['sev', 'val', 'ath', 'om']),
  mgr('mgr_pellegrini', '曼努埃尔·佩莱格里尼', 'CHI', 71, 84, 'tiki_taka', '4-2-3-1', 66, 62, 'bet', ['vil', 'rma', 'mal', 'mci', 'whu']),
  mgr('mgr_michel', '米歇尔·桑切斯', 'ESP', 49, 79, 'tiki_taka', '4-3-3', 78, 68, 'gir', ['ray', 'hue']),

  // ==================== Serie A Managers ====================
  mgr('mgr_motta', '蒂亚戈·莫塔', 'ITA', 42, 81, 'tiki_taka', '4-2-3-1', 80, 78, 'juv', ['gen', 'spe', 'bol']),
  mgr('mgr_conceicao', '塞尔吉奥·孔塞桑', 'POR', 50, 82, 'gegenpress', '4-4-2', 68, 92, 'acm', ['nan', 'fcp']),
  mgr('mgr_ranieri', '克劳迪奥·拉涅利', 'ITA', 73, 84, 'counter_attack', '4-4-2', 68, 56, 'rom', ['che', 'juv', 'int', 'asm', 'lei', 'sam', 'cag']),
  mgr('mgr_baroni', '马尔科·巴罗尼', 'ITA', 61, 75, 'wing_play', '4-2-3-1', 66, 72, 'laz', ['lec', 'ver']),
  mgr('mgr_palladino', '拉斐尔·帕拉迪诺', 'ITA', 41, 77, 'balanced', '3-4-2-1', 78, 70, 'fio', ['mon_i']),
  mgr('mgr_italiano', '文森佐·意大利亚诺', 'ITA', 47, 78, 'gegenpress', '4-2-3-1', 74, 78, 'bol', ['spe', 'fio']),
  mgr('mgr_fabregas', '塞斯克·法布雷加斯', 'ESP', 37, 73, 'tiki_taka', '4-2-3-1', 82, 66, 'com', []),

  // ==================== Bundesliga & Ligue 1 Managers ====================
  mgr('mgr_kovac', '尼科·科瓦奇', 'CRO', 53, 79, 'gegenpress', '4-2-3-1', 66, 86, 'bvb', ['sge', 'fcb_m', 'asm', 'wol_g']),
  mgr('mgr_rose', '马尔科·罗泽', 'GER', 48, 81, 'gegenpress', '4-4-2', 78, 72, 'rbl', ['bmg', 'bvb']),
  mgr('mgr_hoeness', '塞巴斯蒂安·赫内斯', 'GER', 42, 81, 'tiki_taka', '4-2-3-1', 84, 70, 'vfb', ['hof']),
  mgr('mgr_hutter', '阿迪·许特尔', 'AUT', 55, 79, 'gegenpress', '4-2-3-1', 74, 74, 'asm', ['sge', 'bmg']),
  mgr('mgr_fonseca', '保罗·丰塞卡', 'POR', 52, 80, 'tiki_taka', '4-2-3-1', 72, 74, 'ol', ['fcp', 'bra_p', 'rom', 'losc', 'acm']),
  mgr('mgr_genesio', '布鲁诺·热内西奥', 'FRA', 58, 78, 'balanced', '4-2-3-1', 76, 68, 'losc', ['ol', 'bjg', 'ren']),

  // ==================== Other Europe & Global Active Managers ====================
  mgr('mgr_lage', '布鲁诺·拉热', 'POR', 48, 78, 'balanced', '4-3-3', 84, 68, 'ben', ['wol', 'bot']),
  mgr('mgr_farioli', '弗朗切斯科·法里奥利', 'ITA', 36, 76, 'tiki_taka', '4-3-3', 82, 74, 'aja_n', ['nic']),
  mgr('mgr_bosz', '彼得·博斯', 'NED', 61, 80, 'gegenpress', '4-3-3', 80, 72, 'psv', ['aja_n', 'bvb', 'b04', 'ol']),
  mgr('mgr_van_persie', '罗宾·范佩西', 'NED', 41, 70, 'tiki_taka', '4-3-3', 84, 66, 'fey', ['hee']),
  mgr('mgr_buruk', '奥坎·布鲁克', 'TUR', 51, 78, 'gegenpress', '4-2-3-1', 64, 72, 'gal', ['ibf']),
  mgr('mgr_solskjaer', '奥勒·索尔斯克亚', 'NOR', 52, 76, 'counter_attack', '4-2-3-1', 74, 52, 'bes', ['car', 'mun']),
  mgr('mgr_rodgers', '布伦丹·罗杰斯', 'SCO', 52, 81, 'tiki_taka', '4-3-3', 76, 72, 'cel_s', ['swa', 'liv', 'lei']),
  mgr('mgr_filipe_luis', '费利佩·路易斯', 'BRA', 39, 73, 'tiki_taka', '4-2-3-1', 80, 68, 'fla', []),
  mgr('mgr_abel_ferreira', '阿贝尔·费雷拉', 'POR', 46, 82, 'counter_attack', '4-2-3-1', 76, 84, 'pal_b', ['bra_p']),
  mgr('mgr_gallardo', '马塞洛·加利亚多', 'ARG', 49, 82, 'gegenpress', '4-3-3', 82, 80, 'riv', ['itt']),
  mgr('mgr_jesus', '若热·热苏斯', 'POR', 70, 81, 'wing_play', '4-2-3-1', 56, 88, 'hil', ['ben', 'scp', 'fla', 'fen']),
  mgr('mgr_pioli', '斯特凡诺·皮奥利', 'ITA', 59, 82, 'balanced', '4-2-3-1', 72, 68, 'nsr', ['laz', 'int', 'fio', 'acm']),
  mgr('mgr_blanc', '洛朗·布兰科', 'FRA', 59, 79, 'tiki_taka', '4-3-3', 62, 64, 'itt', ['psg', 'ol']),
  mgr('mgr_muscat', '凯文·穆斯卡特', 'AUS', 51, 72, 'gegenpress', '4-2-3-1', 64, 78, 'shp', ['yfm']),
  mgr('mgr_slutsky', '列昂尼德·斯卢茨基', 'SRB', 54, 72, 'balanced', '4-3-1-2', 68, 70, 'shs', ['hul']),

  // ==================== Iconic Era Managers (2014–2024 snapshots) ====================
  mgr('mgr_zidane', '齐内丁·齐达内', 'FRA', 52, 96, 'balanced', '4-3-3', 64, 72, null, ['rma']),
  mgr('mgr_wenger', '阿尔塞纳·温格', 'FRA', 75, 92, 'tiki_taka', '4-2-3-1', 92, 64, null, ['asm', 'ars']),
  mgr('mgr_allegri', '马西米利亚诺·阿莱格里', 'ITA', 57, 89, 'catenaccio', '3-5-2', 58, 78, null, ['cag', 'acm', 'juv']),
  mgr('mgr_spalletti', '卢西亚诺·斯帕莱蒂', 'ITA', 66, 86, 'tiki_taka', '4-3-3', 70, 80, null, ['udi', 'rom', 'int', 'nap']),
  mgr('mgr_sarri', '毛里齐奥·萨里', 'ITA', 66, 84, 'tiki_taka', '4-3-3', 56, 76, null, ['emp', 'nap', 'che', 'juv', 'laz']),
  mgr('mgr_ten_hag', '埃里克·滕哈赫', 'NED', 55, 80, 'tiki_taka', '4-2-3-1', 80, 82, null, ['utr', 'aja_n', 'mun']),
  mgr('mgr_xavi', '哈维·埃尔南德斯', 'ESP', 45, 82, 'tiki_taka', '4-3-3', 90, 74, null, ['fcb']),
  mgr('mgr_koeman', '罗纳德·科曼', 'NED', 62, 81, 'balanced', '4-3-3', 76, 80, null, ['aja_n', 'ben', 'val', 'fey', 'sou', 'eve', 'fcb']),
  mgr('mgr_benitez', '拉法·贝尼特斯', 'ESP', 65, 84, 'catenaccio', '4-2-3-1', 54, 84, null, ['val', 'liv', 'int', 'che', 'nap', 'rma', 'new', 'eve', 'cel']),
  mgr('mgr_van_gaal', '路易斯·范加尔', 'NED', 73, 90, 'tiki_taka', '3-4-1-2', 88, 92, null, ['aja_n', 'fcb', 'az', 'fcb_m', 'mun']),
  mgr('mgr_bielsa', '马塞洛·贝尔萨', 'ARG', 69, 84, 'gegenpress', '3-3-1-3', 82, 90, null, ['ath', 'om', 'losc', 'lee']),
  mgr('mgr_favre', '吕西安·法夫尔', 'SUI', 67, 79, 'balanced', '4-2-3-1', 78, 66, null, ['bsc', 'bmg', 'nic', 'bvb']),
  mgr('mgr_jardim', '莱昂纳多·雅尔丁', 'POR', 50, 79, 'counter_attack', '4-4-2', 82, 72, null, ['bra_p', 'scp', 'asm']),
  mgr('mgr_galtier', '克里斯托夫·加尔蒂埃', 'FRA', 58, 79, 'counter_attack', '4-4-2', 66, 76, null, ['asse', 'losc', 'nic', 'psg']),
  mgr('mgr_kovac_n', '马泰奥·特德斯科', 'GER', 39, 74, 'balanced', '4-2-3-1', 72, 70, null, ['s04', 'rbl']),
  mgr('mgr_heykes', '尤普·海因克斯', 'GER', 79, 93, 'balanced', '4-2-3-1', 68, 74, null, ['rma', 'ath', 'b04', 'fcb_m']),
];

export const MANAGERS_MAP: Record<string, ManagerEntity> = Object.fromEntries(
  MANAGERS.map((m) => [m.id, m]),
);
