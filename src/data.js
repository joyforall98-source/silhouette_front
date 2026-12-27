// 게임 데이터: 맵, 생산·공습·연구 항목, 유닛 능력치, 날씨. 숫자는 2D 원본에서 출발했고, 전장에 앞뒤 폭이 생기며 바뀐 값에는 [3D] 표시가 있다.
// 단위: 길이 1 = 원본의 1픽셀(병사 키 약 28), 시간은 초.

export const START_CR=400, BASE_HQ=150, INCOME=6;   // INCOME: 초당 크레딧
export const FIELD=130;                               // [3D] 전장 앞뒤 폭의 절반: 유닛은 |z| <= FIELD 안에서 움직인다

export const LEVELS=[
  {name:"갈대 평원",diff:"입문",w:3200,trees:.2,tree:"reed",
   alt:x=>14+9*Math.sin(x/230)+5*Math.sin(x/83+2)},
  {name:"붉은 숲 능선",diff:"보통",w:4700,trees:.9,tree:"pine",
   alt:x=>12+105/(1+Math.exp(-(x-1590)/124))-60/(1+Math.exp(-(x-3180)/194))+6*Math.sin(x/70)},
  {name:"마른 협곡",diff:"보통",w:4900,trees:.3,tree:"dead",
   alt:x=>130-115*Math.exp(-(((x-2450)/844)**2))+7*Math.sin(x/64)},
  {name:"긴 국경선",diff:"어려움",w:6500,trees:.45,tree:"mixed",
   alt:x=>50+34*Math.sin(x/380+.7)+22*Math.sin(x/141)+7*Math.sin(x/52)},
];

// tab: units(생산) | strikes(공습: 쏠 때 지불, 이후 재사용 대기) | rd(연구). r: 공습 범위
export const ITEMS={
  ranger:{tab:"units",name:"소총병",cost:60,time:1.2,max:12,open:true,
    desc:"기본 보병입니다. 싸고 빠르며 지상과 공중을 모두 쏘지만 장갑에는 약합니다."},
  rocket:{tab:"units",name:"로켓병",cost:150,time:2.2,max:8,req:"rd_rocket",
    desc:"차량 잡는 보병입니다. 로켓 한 발로 장갑 트럭에 큰 피해를 줍니다. 공중은 못 쏩니다."},
  badger:{tab:"units",name:"경전차 배저",cost:480,time:5,max:6,req:"rd_badger",
    desc:"튼튼한 경전차입니다. 포탄이 폭발해 주변 적도 함께 쓰러뜨립니다."},
  hornet:{tab:"units",name:"공격 헬기 호넷",cost:950,time:8,max:4,req:"rd_hornet",
    desc:"기관포와 대전차 미사일을 쓰는 헬기입니다. 대공 차량을 조심하세요."},
  pelican:{tab:"units",name:"수송 헬기 펠리컨",cost:650,time:7,max:3,req:"rd_pelican",
    desc:"소총병 넷과 로켓병 하나를 원하는 지점에 내려 줍니다. 선택한 뒤 투하 지점을 지정하세요."},
  burrow:{tab:"units",name:"땅굴 침투조",cost:520,time:6,max:3,req:"rd_tunnel",
    desc:"땅속으로 파고들어 적 전열 뒤에서 솟아오릅니다. 소총병 둘과 로켓병 하나가 나옵니다. 땅속에서는 공격받지 않습니다."},
  mole:{tab:"units",name:"벙커버스터",cost:600,time:6,max:3,req:"rd_mole",
    desc:"땅속을 파고들어 가장 튼튼한 적 차량 바로 밑에서 터지는 관통 폭탄입니다. 중전차 잡는 용도입니다."},
  lance:{tab:"strikes",name:"정밀 미사일 랜스",cost:220,cool:12,req:"rd_lance",target:"ground",
    desc:"지상 목표 하나를 추적해 강하게 타격합니다. 적을 직접 클릭하거나 지점을 지정합니다."},
  falcon:{tab:"strikes",name:"요격 미사일 송골매",cost:260,cool:10,req:"rd_falcon",target:"air",
    desc:"가장 가까운 적 항공기를 스스로 찾아가 격추합니다."},
  hail:{tab:"strikes",name:"박격포 탄막 우박",cost:520,cool:25,req:"rd_hail",target:"point",r:110,
    desc:"지정 지점 주변에 박격포탄 열두 발을 떨어뜨립니다."},
  smoke:{tab:"strikes",name:"연막 차단",cost:300,cool:30,req:"rd_smoke",target:"point",r:130,
    desc:"9초 동안 연막을 칩니다. 연막 안의 적은 느려지고 사격을 하지 못합니다."},
  mine:{tab:"strikes",name:"살포식 지뢰",cost:240,cool:14,req:"rd_mine",target:"point",r:80,
    desc:"적의 진격로를 가로막는 띠 모양으로 지뢰 다섯 발을 묻습니다. 적 지상 유닛이 가까이 지나가면 터집니다. 항공기와 땅속 유닛에는 반응하지 않습니다."},
  thunder:{tab:"strikes",name:"융단 폭격 천둥",cost:2400,cool:90,req:"rd_thunder",target:"point",r:450,
    desc:"폭격기가 전장을 가로질러 긴 구역을 한 번에 쓸어 냅니다. 비싸지만 위기를 뒤집습니다."},
  rd_rocket:{tab:"rd",name:"로켓병 훈련",cost:350,time:6,open:true,icon:"rocket",
    desc:"로켓병을 생산할 수 있게 됩니다."},
  rd_lance:{tab:"rd",name:"랜스 배치",cost:400,time:6,open:true,icon:"lance",
    desc:"정밀 미사일 랜스를 공습 목록에 추가합니다."},
  rd_falcon:{tab:"rd",name:"송골매 배치",cost:600,time:8,open:true,icon:"falcon",
    desc:"요격 미사일 송골매를 공습 목록에 추가합니다. 적 정찰기가 나오기 전에 준비하세요."},
  rd_smoke:{tab:"rd",name:"연막탄 보급",cost:500,time:8,open:true,icon:"smoke",
    desc:"연막 차단을 공습 목록에 추가합니다."},
  rd_mine:{tab:"rd",name:"공병 지뢰 보급",cost:600,time:8,open:true,icon:"mine",
    desc:"살포식 지뢰를 공습 목록에 추가합니다."},
  rd_tunnel:{tab:"rd",name:"땅굴 굴착",cost:1400,time:10,req:"rd_mine",icon:"burrow",
    desc:"땅굴 침투조를 생산할 수 있게 됩니다. 공병 지뢰 보급을 먼저 마쳐야 합니다."},
  rd_mole:{tab:"rd",name:"벙커버스터 개발",cost:2000,time:12,req:"rd_tunnel",icon:"mole",
    desc:"벙커버스터를 생산할 수 있게 됩니다. 땅굴 굴착을 먼저 마쳐야 합니다."},
  rd_badger:{tab:"rd",name:"경전차 도입",cost:900,time:10,req:"rd_rocket",icon:"badger",
    desc:"경전차 배저를 생산할 수 있게 됩니다. 로켓병 훈련을 먼저 마쳐야 합니다."},
  rd_bounty:{tab:"rd",name:"전과 수당",cost:1000,time:8,open:true,icon:"bounty",
    desc:"적을 처치할 때 받는 크레딧이 30% 늘어납니다."},
  rd_hail:{tab:"rd",name:"박격포 진지",cost:1200,time:12,req:"rd_lance",icon:"hail",
    desc:"박격포 탄막 우박을 공습 목록에 추가합니다. 랜스 배치를 먼저 마쳐야 합니다."},
  rd_fort:{tab:"rd",name:"참호 보강",cost:1500,time:10,open:true,icon:"fort",
    desc:"본부 최대 방어력이 100 늘어나고 방어력이 모두 회복됩니다."},
  rd_drill:{tab:"rd",name:"신속 편성",cost:1600,time:10,open:true,icon:"drill",
    desc:"모든 유닛의 생산 시간이 30% 줄어듭니다."},
  rd_pelican:{tab:"rd",name:"수송 헬기 도입",cost:1800,time:12,req:"rd_badger",icon:"pelican",
    desc:"수송 헬기 펠리컨을 생산할 수 있게 됩니다. 경전차 도입을 먼저 마쳐야 합니다."},
  rd_hornet:{tab:"rd",name:"공격 헬기 도입",cost:2200,time:14,req:"rd_badger",icon:"hornet",
    desc:"공격 헬기 호넷을 생산할 수 있게 됩니다. 경전차 도입을 먼저 마쳐야 합니다."},
  rd_thunder:{tab:"rd",name:"융단 폭격 승인",cost:5000,time:16,req:"rd_hail",icon:"thunder",
    desc:"융단 폭격 천둥을 공습 목록에 추가합니다. 박격포 진지를 먼저 마쳐야 합니다."},
};

// side: 1 아군(흰색), -1 적(형광). w: 무기(acc 지상 명중률, air 공중 명중률, veh 차량 피해 배율). breach: 본부에 닿았을 때 깎는 방어력
export const UNIT={
  ranger: {side:1, hp:90, speed:26,name:"소총병",     w:{dmg:10,rate:.6,range:235,acc:.66,air:.28,veh:.42}},   // [3D] 전선이 앞뒤로 퍼져 약해진 만큼 보정 (원본 225/.55/.25/.35)
  rocket: {side:1, hp:80, speed:22,name:"로켓병",     w:{dmg:110,rate:2.7,range:300}},   // [3D] (원본 3/290)
  badger: {side:1, hp:380,speed:22,name:"경전차 배저",veh:true,w:{dmg:95,rate:2.4,range:370}},
  hornet: {side:1, hp:240,speed:72,name:"공격 헬기 호넷",air:true,w:{dmg:8,rate:.1,range:320,acc:.3,air:.35,veh:.5}},
  pelican:{side:1, hp:160,speed:92,name:"수송 헬기 펠리컨",air:true},
  burrow: {side:1, hp:200,speed:70,name:"땅굴 침투조",under:true},
  mole:   {side:1, hp:150,speed:85,name:"벙커버스터",under:true},
  sapper: {side:-1,hp:70, speed:24,name:"적 땅굴 공병",under:true,reward:40,breach:8,w:{dmg:9,rate:.8,range:200,acc:.45,air:.2,veh:.35}},
  grunt:  {side:-1,hp:80, speed:22,name:"적 보병",reward:10,breach:5,w:{dmg:9,rate:.7,range:210,acc:.45,air:.2,veh:.35}},
  armor:  {side:-1,hp:260,speed:34,name:"적 장갑 트럭",veh:true,reward:45,breach:15},
  flak:   {side:-1,hp:150,speed:28,name:"적 대공 차량",veh:true,reward:35,breach:10,w:{dmg:22,rate:.2,range:360,acc:.3}},
  launcher:{side:-1,hp:170,speed:16,name:"적 로켓 발사대",veh:true,reward:120,breach:20},
  scout:  {side:-1,hp:70, speed:68,name:"적 정찰기",air:true,reward:70,breach:10},
  heavy:  {side:-1,hp:1100,speed:12,name:"적 중전차",veh:true,reward:400,breach:40,w:{dmg:90,rate:2.8,range:400}},
};

export const WEATHER={
  clear:{name:"맑음",fx:"전투 조건 정상"},
  rain:{name:"비",fx:"명중률 -20%, 사거리 -10%, 지상 이동 -10%",acc:.2,range:.1,move:.1},
  storm:{name:"뇌우",fx:"명중률 -30%, 강풍, 낙뢰 주의",acc:.3,range:.12,move:.15,wind:1,bolt:1},
  fog:{name:"안개",fx:"사거리 -30%, 명중률 -10%",acc:.1,range:.3},
  wind:{name:"강풍",fx:"포탄·로켓·폭탄이 바람에 밀림",wind:1},
  snow:{name:"눈",fx:"지상 이동 -25%, 사거리 -15%",acc:.1,range:.15,move:.25},
};
// 맵별 기후: 날씨가 뽑힐 상대 확률
export const WX_BIAS=[
  {clear:3,rain:2,wind:3,fog:1,storm:1,snow:0},
  {clear:2,rain:3,fog:3,storm:2,wind:1,snow:1},
  {clear:3,wind:3,storm:1,fog:1,rain:1,snow:0},
  {clear:2,snow:3,storm:2,fog:2,rain:1,wind:2},
];
