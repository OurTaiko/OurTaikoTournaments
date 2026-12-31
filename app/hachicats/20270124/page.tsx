import type { Metadata } from "next";
import UpcomingEvent from "@/components/registration/upcoming-event";
import * as s from "@/components/styles";
import { HACHICATS_2027_WINTER_ID, tournaments } from "@/lib/tournaments";

const event = tournaments.find(event => event.id === HACHICATS_2027_WINTER_ID)!;

export const metadata: Metadata = { title: `${event.name} · HachiCats`, description: event.description };

const sections: { title: string; items: string[] }[] = [
  { title: "赛事流程", items: [
    "1 月 1 日：开始报名，需要填写赛事群公布的报名码。",
    "1 月 11 日：公布分组与曲库，之后仍可继续报名。",
    "1 月 24 日 12:00：正式比赛，按暹罗组、狸花组、布偶组、猞猁组的顺序进行。",
  ] },
  { title: "分组", items: [
    "由主办方按 rating 从低到高分为暹罗、狸花、布偶、猞猁四组，报名时不用选择。",
    "某组超过 16 人时，rating 前 14 名直接进入正赛，其余选手游玩一首指定曲，争夺最后 2 个名额。",
  ] },
  { title: "正赛", items: [
    "每组单败淘汰，总分高者晋级；半决赛败者进入季军赛。",
    "每位选手从本组曲库选 2 首，再由双方各从对手所选的 2 首中选 1 首作为比赛曲目。",
    "16 进 8 和 8 进 4 中，rating 低于对手 0.50 及以上的选手先攻，否则猜拳决定。",
    "季军赛和决赛增加一首现场公布的指定曲。",
  ] },
];

export default function Page() {
  return <UpcomingEvent event={event} time="12:00 开始" venue="猫鼓旗舰店（七莘路1599弄平金中心B2）">
    {sections.map(({ title, items }) => <section key={title} className="mb-7">
      <h2 className={s.sectionTitle}>{title}</h2>
      <ul className="mt-3 list-disc pl-5 text-[14px] leading-[1.9] text-muted-foreground">
        {items.map(item => <li key={item}>{item}</li>)}
      </ul>
    </section>)}
    <p className={s.songNote}>规则如有调整，以主办方公布为准。</p>
  </UpcomingEvent>;
}
