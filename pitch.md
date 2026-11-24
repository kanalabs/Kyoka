# Kyoka (Product A): fan membership and licensing on Soneium

- Working name: Kyoka (許可, "permission"). Trademark and domain not checked.
- Application category (form Q3): IP/Media
- Status: draft v2 for team review, 2026-11-19. Claims checked against sources. Items marked [CHECK] are not verified.

## One-liner

Fans hold a membership token for an official IP. The token unlocks perks and a license to make and sell fan works. Each sale records the royalty split on Soneium, and the app pays the IP owner and the fan creator.

## Problem

- Japan has a large fan-work (二次創作) culture. Many IP owners tolerate fan works but do not license them. Fan creators work in a legal grey zone, and IP owners usually earn nothing from this activity.
- IP owners that allow fan works handle permission by hand. For example, the Piapro Character License for Hatsune Miku allows free non-commercial use. Small paid runs (for example, doujinshi) need an application through Piapro Link. Other commercial use needs a separate license from Crypton.
- Korea added a publicity right to its Unfair Competition Prevention Act in 2022. Agencies now have a legal tool against unofficial goods, but they have no easy way to license them.
- Fans have no portable proof of their membership or their creative work.

## How it works

1. A fan gets a membership token for an IP. The token is a non-transferable membership NFT, or the IP's existing Soneium token (for example, a Moriusa Soneium Edition NFT) if counsel confirms that the token is not a financial product.
2. The token unlocks a license tier. Example tiers: personal use, fan art for sale, fan goods for sale.
3. The fan makes a work and submits it.
4. The work goes through automatic filters and then the IP owner's approval queue. Pre-approved templates let most works pass without a manual review.
5. The approved work goes on sale in the app.
6. At each sale, the app records the royalty split onchain. The IP owner and the creator receive their shares.
7. Each IP, license, and derivative work goes into Soneium's IP Registry and IP Graph.

User experience:
- Login with LINE, Google, Apple, or a passkey. No wallet setup.
- No gas fees. Startale account abstraction and paymaster sponsor the gas.
- Checkout in yen.

## Phase 1 scope (build only after Gate 3)

- Japan only.
- One IP: Moriusa (Super State Holdings), the first IP Token on Soneium. We have no contact with the owner yet. A letter of intent is necessary.
- Human-made digital goods only: fan art, stickers, wallpapers, icons.
- Membership-token gating (a wallet balance check).
- Approval queue and content filters for the IP owner.
- Yen checkout through a licensed payment provider.
- Onchain license and royalty records on Soneium.
- Apply for listings on Play Onchain and the Startale App. Sony and Startale decide the listings.

Not in phase 1: physical goods, Korea, AI-assisted works, our own token, trading of any token, and pre-orders.

## Roadmap (slides only until funded)

| Market | What gets licensed | Who approves | Where the money comes from |
|---|---|---|---|
| Character IP (phase 1) | Fan art and fan goods | The IP owner, through the approval queue | Sales in the app. The royalty split happens at checkout. |
| VTuber clips | Clips of streams (切り抜き) | The agency | YouTube ad revenue that the clipper reports. We settle the agency share after the report. |
| 3D avatars | Avatars and outfits | The creator sets the terms once | License sales and resales in the app |

- VTuber agencies already manage clip permission by hand. Nijisanji requires clip channels to register through a form. VSPO! uses prior review and permission for clips outside its standard conditions.
- BOOTH sales of 3D models grew from about ¥5.8B in 2024 to about ¥10.4B in 2025. The VRM avatar format already contains license fields (commercial use, redistribution, modification). [CHECK: map these fields to ERC-8432 when its spec is public.]
- AI licensing rail (later): AI apps read machine-readable license terms and buy a license. Soneium says ERC-8432 supports this. We found no public spec yet. AI use is off by default. Each IP owner turns it on. This matches the prior-permission position of CODA (October 2025). Sony's Aniplex is a CODA member.

## What Soneium gets (form Q18 and Q19)

- A consumer app on Soneium's tokenized-IP stack: IP Registry, IP Graph, IP Execution Layer, and ERC-8432. We found no third-party app on this stack yet. We also found no public SDK or API, so this depends on Soneium giving access.
- A use for IP Tokens: if counsel approves, holding an IP Token unlocks a license tier. We do not operate an exchange.
- User inflow and IP inflow. Each new IP owner brings its fans and its works into the IP Graph.
- Repeat onchain activity: licenses, approvals, sales, and royalty splits.

Our commitments:
- Launch natively on Soneium.
- Keep the deployment for 18 to 24 months.
- Use Startale account abstraction and paymaster.
- Pay royalties in USDSC where counsel approves it.
- Publish monthly KPI reports.
- Give $SONEIUM holders a fee discount when the token launches.

## What Sony gets (form Q20)

- IP and content: Sony-group IP owners can turn fan activity into licensed revenue and keep control of it.
- Distribution: Play Onchain, the Startale App, and the Soneium Portal, if Sony and Startale accept the listings.
- A permission-first licensing system for fan works and AI use, in line with the CODA position.
- Possible later partners: Aniplex and Crunchyroll (anime), and Sony Music (music rights through KENDRIX, which works with Soneium). We have no contact with them.

## Business model [NUMBERS TO SET]

- Platform fee on each sale of a fan work: [X]%.
- Fee for commercial license tiers, shared with the IP owner: [X].
- Later: a licensing and approval tool for IP owners (business-to-business fee): [X].

## Token strategy (criterion: "a clear token economy strategy")

- Access token: the Soneium IP Token of each IP, or a non-transferable membership NFT.
  - Access rights: license tiers and perks.
  - Incentives: creator rank and featured placement.
- No tradable token of our own in phase 1. No token sales to Korean users.
- $SONEIUM: fee discount for holders after the token launches.
- Project token: consider it only after 6 or more months of usage data. Japanese IEO: "under consideration".

## Legal design (Japan first; counsel must confirm)

- Fans pay in yen through a licensed payment provider. Do not use ipUSD for fan payments, because it is the entry token for the IP Vault royalties product.
- Pay royalties in yen to Japanese payees at first. Use USDSC only where counsel approves it under the stablecoin and funds-transfer rules.
- Allow paid sales and crypto features only for users who are 18 or older. [CHECK: the age profile of Moriusa's audience. If many fans are minors, phase 1 needs a minor-safe design.]
- Do not hold users' crypto. Do not use bonds that we can slash.
- AI use is off by default and on only by opt-in per IP owner. Mark human authorship on each work.
- Do not link membership tokens to any yield product (no IP Bond gating, no ipUSD gating).
- Korea later: a local partner, licenses under the publicity right, and no crypto payments from Korean consumers.

## Competition

- BOOTH (pixiv) is the main market for fan goods in Japan. Fan works on it do not pay automatic royalties to the original IP owner.
- Story Protocol has the same licensing and royalty concept on its own chain. We found no public data that shows strong fan use.
- Our difference: official licenses from the IP owner, approval tools, and yen checkout. Sony distribution is a difference only if Sony lists the app. The difference is not the protocol.

## Team

Strengths (all numbers are self-reported):
- Kana Paymaster on Aptos: gas sponsorship in production. [CHECK: the founder site says 370M+ sponsored transactions, and the Xyra site says 2M+ transactions. Use one checked number.]
- ERC-4337 smart-wallet SDK (the founder site says 14+ networks).
- Payment and settlement engineering.
- No EVM L2 or Soneium deployment yet.

Gaps and the plan for each gap:
- No consumer or IP product. Plan: get a letter of intent from Moriusa's owner.
- No presence in Japan. Plan: add a Japanese-speaking business lead or partner.
- Public profile. Plan: publish a fact sheet with verified numbers only, and confirm the founder's role and equity.

## KPIs (higher is better; set the targets with Sony)

| KPI (higher is better) | Target |
|---|---|
| IP owners with signed agreements | [TBD] |
| Licensed fan creators | [TBD] |
| Approved works | [TBD] |
| Paid sales per month | [TBD] |
| Monthly active wallets | [TBD] |
| 90-day retention of buyers | [TBD] |
| Royalties paid to IP owners | [TBD] |

## Gates (spend only after each signal)

| Gate | Signal that we need in writing | What we release |
|---|---|---|
| 0 | None | Application, one-page site, clickable demo, fact sheet. Cap this spend at [X]. |
| 1 | Selection, plus Soneium confirms access to the IP stack, plus a letter of intent from Moriusa's owner | Testnet prototype on Minato |
| 2 | Non-binding Sony term sheet (instrument, amount, tranche dates) | Legal entity, Japanese counsel, audit scope |
| 3 | Signed investment documents and the first tranche received | Phase 1 mainnet build |
| 4 | Second tranche after the agreed milestones | VTuber clips market, then 3D avatars |

Stop rule: if no term sheet arrives by the end of March 2027, stop and keep the demo for other investors.

## Investment ask [AMOUNTS TO SET]

- Sony: convertible equity (J-KISS in a Japanese KK, or a SAFE), in two tranches tied to milestones. Our proposal is JPY 15M to 50M. This is not a Sony figure.
- Soneium or Startale: a milestone grant for the audit and marketing.
- Token side letter: only if Sony asks for one, and only after counsel confirms it.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| The IP owner does not sign | Make the letter of intent part of Gate 1. Ask the Soneium team for the introduction. |
| The IP owner's review takes too much time | Use pre-approved templates and automatic filters |
| Soneium's IP stack is not open to third parties | Ask for access at Gate 1. If necessary, keep license records in our own contracts and move to ERC-8432 when the spec is public. |
| Soneium builds its own licensing app on the Portal | Ask early. Offer to build it for them. |
| Backlash against AI from fans or IP owners | AI off by default; human-made works only in phase 1 |
| Payment and stablecoin rules | Yen checkout through a licensed provider; counsel review before launch |

## Application form answer guide

| Question | Answer |
|---|---|
| Q2 Project name | Kyoka |
| Q3 Category | IP/Media |
| Q4 Stage | Idea (MVP if the demo is live before you submit) |
| Q5 Website or demo | One-page site and clickable demo |
| Q6 Users | 0-1,000 |
| Q7 Onchain status | Planning |
| Q8 Team | [TEAM TO CONFIRM]. Try to reach "Founder + Tech + Biz". |
| Q9 Entity | [TEAM TO CONFIRM] |
| Q10 HQ | Asia (excluding restricted countries), or Japan if you set up a Japanese KK |
| Q11 Funds raised | [TEAM TO CONFIRM]. For a new entity: "Not raised". If you apply as Xyra Labs, state its seed round ($2M, reported November 2023). |
| Q12 Backers | [TEAM TO CONFIRM] |
| Q13 Runway | [TEAM TO CONFIRM] |
| Q14 Founder background | Startup |
| Q15 Compliance | No ties to antisocial forces |
| Q16 Token status | Not issued, planned (access token = membership NFT, or an IP Token if counsel approves) |
| Q17 IEO plan | Under consideration |
| Q18 Launch plan on Soneium | Clear |
| Q19 Contribution to Soneium | User inflow; IP inflow |
| Q20 Synergy with Sony | IP/content; Distribution |
| Q21 and Q22 Prior Sony contact | [TEAM: name any Sony or Soneium contact] |
| Free text | Use the one-liner and "How it works". State that the team also applies with Product B. |

Do not put confidential information in the form. Sony's terms give no confidentiality for unsolicited ideas.

## Open items for the team

- Product name.
- Product lead. If possible, name a different lead for each of the two applications.
- Founder role and equity (the public profile shows "Head of Engineering").
- The path to Moriusa's owner (through the Soneium team).
- The legal nature of the Moriusa Soneium token.
- One checked paymaster number.
- Japanese counsel.
- Entity: Japanese KK or Singapore.
- The investment amount and the cap on pre-signal spend.

## Sources

- [Sony incubation program page](https://onchain-entertainment.sony.com/en/incubation-program/)
- [Application question list (PDF)](https://onchain-entertainment.sony.com/assets/pdf/application_question_list.pdf)
- [Sony Play Onchain](https://onchain-entertainment.sony.com/en/play-onchain/)
- [Chainwire: Soneium token and tokenized IP announcement, 2026-10-26](https://chainwire.org/2026/10/26/soneium-enters-a-new-era-of-onchain-entertainment-with-native-ecosystem-token-and-tokenized-ips-in-the-ai-era/)
- [Phemex: Soneium to support ERC-8432](https://phemex.com/news/article/soneium-to-support-erc8432-standard-for-onchain-ip-and-licensing-98948)
- [eGamers: Moriusa on Soneium](https://egamers.io/?p=127684)
- [Soneium docs: account abstraction](https://docs.soneium.org/docs/builders/tools/account-abstraction)
- [Automaton: CODA, Aniplex and Sora 2](https://automaton-media.com/en/news/sonys-aniplex-bandai-namco-and-other-japanese-publishers-demand-end-to-unauthorized-training-of-openais-sora2-through-coda/)
- [Soneium blog: KENDRIX](https://soneium.org/en/blog/Soneium-KENDRIX)
- [Inside Games: VTuber clip guidelines](https://www.inside-games.jp/article/2025/05/23/167608.html)
- [GameBusiness: BOOTH 3D model sales](https://www.gamebusiness.jp/article/2026/02/07/26157.html)
- [ITmedia: Piapro Character License](https://www.itmedia.co.jp/news/article/1212/17/1121217030/)
- [Soneium Portal](https://portal.soneium.org)
- [Founder site (team numbers)](https://0xanto.xyz)
- [Story docs: royalty module](https://docs.story.foundation/concepts/royalty-module/overview.md)
