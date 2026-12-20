window.MR = window.MR || {};

/* 简繁转换：仅影响显示文本，不修改原书。字符映射表与桌面端一致（1:1 等长替换，文本偏移保持不变）。 */
MR.hanzi = (function () {
  const S2T_PAIRS = "个個们們这這为為与與书書门門问問间間闻聞关關开開会會见見现現观觀欢歡权權对對时時长長头頭页頁题題读讀说說话話讲講谁誰请請谢謝让讓认認识識记記许許论論语語词詞试試谈談议議变變爱愛亲親儿兒几幾机機飞飛风風马馬鸟鳥鱼魚龙龍龟龜云雲电電气氣车車轮輪转轉轻輕较較边邊过過还還进進远遠运運达達连連选選递遞逻邏邮郵乡鄉亿億仅僅从從众眾优優传傳伟偉伤傷价價体體余餘侧側侨僑俭儉债債倾傾偿償储儲党黨兰蘭兴興养養兽獸内內冈岡册冊写寫军軍农農冯馮冲衝决決况況冻凍净淨准準凉涼减減凑湊凤鳳凭憑凯凱击擊划劃刘劉则則刚剛创創删刪别別制製剧劇劝勸办辦务務动動劲勁劳勞势勢勋勳区區医醫华華协協单單卖賣卢盧卫衛却卻厂廠厅廳历歷厉厲压壓厌厭厕廁县縣参參双雙发發叙敘叶葉号號叹嘆后後吓嚇吗嗎听聽启啟员員呜嗚咏詠响響哑啞唤喚喷噴嘱囑团團园園围圍图圖圆圓圣聖场場坏壞块塊坚堅坛壇坝壩坟墳坠墜垄壟垒壘垦墾垫墊执執扩擴扫掃扬揚扰擾抚撫抛拋抢搶护護报報担擔拟擬拥擁择擇挂掛挤擠挥揮损損换換据據捡撿掷擲揽攬搁擱搂摟搅攪携攜摆擺摇搖撑撐撵攆撷擷撸擼";
  const MAP_S2T = new Map();
  const MAP_T2S = new Map();
  for (let i = 0; i < S2T_PAIRS.length; i += 2) {
    MAP_S2T.set(S2T_PAIRS[i], S2T_PAIRS[i + 1]);
    MAP_T2S.set(S2T_PAIRS[i + 1], S2T_PAIRS[i]);
  }
  function pick(mode) {
    if (mode === "s2t") return MAP_S2T;
    if (mode === "t2s") return MAP_T2S;
    return null;
  }
  function char(ch, mode) {
    const m = pick(mode);
    return (m && m.get(ch)) || ch;
  }
  function text(str, mode) {
    const m = pick(mode);
    if (!m || !str) return str;
    let out = "";
    for (const ch of String(str)) out += m.get(ch) || ch;
    return out;
  }
  function node(root, mode) {
    const m = pick(mode);
    if (!m || !root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.parentElement && n.parentElement.closest("pre,code,script,style")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    let n;
    while ((n = walker.nextNode())) {
      let out = "";
      for (const ch of n.nodeValue) out += m.get(ch) || ch;
      if (out !== n.nodeValue) n.nodeValue = out;
    }
  }
  function label(mode) {
    return mode === "s2t" ? "简→繁" : mode === "t2s" ? "繁→简" : "原文";
  }
  return { text, char, node, label, size: S2T_PAIRS.length / 2 };
})();
