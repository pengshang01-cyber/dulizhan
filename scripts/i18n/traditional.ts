// 只核对繁体成句。不能把「品質檢查」中间的「質檢」当作独立的「质检」替换。
const originalTerms = [
  ["质量检查流程", "品質檢查流程"],
  ["质量检查", "品質檢查"],
  ["质检报告", "品質檢查報告"],
  ["上海赛威认证有限公司", "上海赛威认证有限公司"],
  ["精准通检测认证（广东）有限公司", "精准通检测认证（广东）有限公司"],
] as const;

const oldTerms =
  /(?:報價|產品|服務|印刷|圖案)定制|起訂量|詢盤|電子郵箱|視頻|軟件|在線預覽|品管查|品管報告|質量檢查|質檢報告|屏幕|網絡|保存|通過\s*WhatsApp|數組(?!合)|啓|竪|豎[排紋條褶]|印制/i;

// 烤箱、生产线和工厂照片仍用「設備」，只拦手机、电脑一类的说法。
const deviceAsEquipment =
  /(?:手機|電腦|行動|移動|瀏覽器|本機)設備|設備[^。！？\n]{0,16}(?:\bAR\b|3D|瀏覽器|螢幕|稿件)/;
const equipmentAsDevice =
  /(?:生產|工廠|成型|成形|分杯|烘焙|烘烤|捲口杯|廠房與)裝置|裝置（台）/;

export function traditionalIssue(text: string, source = ""): string {
  const match =
    oldTerms.exec(text) ??
    deviceAsEquipment.exec(text) ??
    equipmentAsDevice.exec(text);
  if (match) return "请核对繁体用词「" + match[0] + "」";
  for (const [zh, hant] of originalTerms)
    if (source.includes(zh) && !text.includes(hant))
      return "应保留「" + hant + "」";
  return "";
}
