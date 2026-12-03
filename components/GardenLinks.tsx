import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { resolveRelative, simplifySlug, FullSlug } from "../util/path"
import { i18n } from "../i18n"
import { classNames } from "../util/lang"
import style from "./styles/gardenLinks.scss"

const MIN_STUB_CHARS = 25
const MAX_NEARBY = 4
const EXCLUDED_BRIDGES = new Set<string>(["/", "index", "blog", "blog/", "now", "what_i_am_working_on"])

export default (() => {
  const GardenLinks: QuartzComponent = ({
    fileData,
    allFiles,
    displayClass,
    cfg,
  }: QuartzComponentProps) => {
    const fullSlug = fileData.slug!
    const slug = simplifySlug(fullSlug)

    // Build lookup & undirected adjacency over non-stub pages
    const fileBySimple = new Map<string, (typeof allFiles)[number]>()
    const adj = new Map<string, Set<string>>()

    for (const f of allFiles) {
      if (!f.slug) continue
      if ((f.text ?? "").trim().length < MIN_STUB_CHARS) continue
      const s = simplifySlug(f.slug as FullSlug)
      fileBySimple.set(s, f)
      adj.set(s, new Set())
    }

    for (const [src, f] of fileBySimple) {
      for (const link of f.links ?? []) {
        if (link === src || !fileBySimple.has(link)) continue
        adj.get(src)!.add(link)
        adj.get(link)!.add(src)
      }
    }

    // Direct backlinks
    const backlinkFiles = allFiles.filter(
      (f) => f.slug && simplifySlug(f.slug as FullSlug) !== slug && f.links?.includes(slug),
    )

    // 2-hop Nearby siblings via shared neighbors (Adamic-Adar weighted)
    const nearbyItems: { file: (typeof allFiles)[number]; viaTitles: string[] }[] = []
    const myNeighbors = adj.get(slug)

    if (myNeighbors && myNeighbors.size > 0 && !EXCLUDED_BRIDGES.has(slug)) {
      const direct = new Set<string>([slug, ...myNeighbors])
      const scores = new Map<string, number>()
      const viaMap = new Map<string, { slug: string; weight: number }[]>()

      for (const mid of myNeighbors) {
        if (EXCLUDED_BRIDGES.has(mid)) continue
        const midNeighbors = adj.get(mid)
        if (!midNeighbors) continue
        const weight = 1 / Math.log(2 + midNeighbors.size)
        for (const cand of midNeighbors) {
          if (direct.has(cand) || EXCLUDED_BRIDGES.has(cand)) continue
          scores.set(cand, (scores.get(cand) ?? 0) + weight)
          if (!viaMap.has(cand)) viaMap.set(cand, [])
          viaMap.get(cand)!.push({ slug: mid, weight })
        }
      }

      const ranked = [...scores.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_NEARBY)

      for (const [candSlug] of ranked) {
        const candFile = fileBySimple.get(candSlug)
        if (!candFile) continue
        const bridges = (viaMap.get(candSlug) ?? [])
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 2)
          .map((b) => fileBySimple.get(b.slug)?.frontmatter?.title ?? b.slug.replace(/[-_]/g, " "))
        nearbyItems.push({ file: candFile, viaTitles: bridges })
      }
    }

    if (backlinkFiles.length === 0 && nearbyItems.length === 0) {
      return null
    }

    const bothPresent = backlinkFiles.length > 0 && nearbyItems.length > 0

    return (
      <div class={classNames(displayClass, "garden-links", bothPresent ? "has-both" : "")}>
        {backlinkFiles.length > 0 && (
          <div class="backlinks">
            <h3>{i18n(cfg.locale).components.backlinks.title}</h3>
            <ul class="garden-link-list">
              {backlinkFiles.map((f) => (
                <li>
                  <a href={resolveRelative(fullSlug, f.slug! as FullSlug)} class="internal">
                    {f.frontmatter?.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {nearbyItems.length > 0 && (
          <div class="nearby">
            <h3>Nearby</h3>
            <ul class="garden-link-list">
              {nearbyItems.map(({ file, viaTitles }) => (
                <li>
                  <a href={resolveRelative(fullSlug, file.slug! as FullSlug)} class="internal">
                    {file.frontmatter?.title}
                  </a>
                  {viaTitles.length > 0 && (
                    <span class="nearby-via">via {viaTitles.join(", ")}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )
  }

  GardenLinks.css = style

  return GardenLinks
}) satisfies QuartzComponentConstructor
