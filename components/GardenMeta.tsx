import { Date as DateEl, getDate } from "./Date"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { simplifySlug, FullSlug } from "../util/path"
import readingTime from "reading-time"
import { classNames } from "../util/lang"
import { i18n } from "../i18n"
import style from "./styles/gardenMeta.scss"

const MIN_STUB_CHARS = 25
const STALE_YEARS = 2

export default (() => {
  const GardenMeta: QuartzComponent = ({
    cfg,
    fileData,
    allFiles,
    displayClass,
  }: QuartzComponentProps) => {
    const text = fileData.text
    if (!text) return null

    const fullSlug = fileData.slug!
    const simpleSlug = simplifySlug(fullSlug)
    const isHome = fullSlug === "index"
    const isList = fullSlug === "blog/index" || fullSlug.startsWith("tags/")
    const isBlog = fullSlug.startsWith("blog/") && fullSlug !== "blog/index"

    if (isList) return null

    if (isHome) {
      const modDate = fileData.dates?.modified ?? getDate(cfg, fileData)
      return (
        <div class={classNames(displayClass, "garden-meta")}>
          <p class="garden-meta-row">
            {modDate && (
              <span>
                last tended <DateEl date={modDate} locale={cfg.locale} />
              </span>
            )}
          </p>
        </div>
      )
    }

    if (isBlog) {
      const pubDate = fileData.dates?.created ?? fileData.dates?.published ?? getDate(cfg, fileData)
      const { minutes } = readingTime(text)
      const displayedTime = i18n(cfg.locale).components.contentMeta.readingTime({
        minutes: Math.ceil(minutes),
      })

      let staleText: string | null = null
      if (pubDate) {
        const ageMs = Date.now() - pubDate.getTime()
        const twoYearsMs = STALE_YEARS * 365.25 * 24 * 60 * 60 * 1000
        if (ageMs > twoYearsMs) {
          const monthYear = pubDate.toLocaleDateString(cfg.locale, {
            month: "short",
            year: "numeric",
          })
          staleText = `Published ${monthYear} — blog posts are timestamped snapshots and allowed to go stale.`
        }
      }

      return (
        <div class={classNames(displayClass, "garden-meta")}>
          <p class="garden-meta-row">
            <span class="garden-meta-badge">blog</span>
            {pubDate && (
              <span>
                published <DateEl date={pubDate} locale={cfg.locale} />
              </span>
            )}
            <span class="garden-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>{displayedTime}</span>
          </p>
          {staleText && <p class="garden-stale-note">{staleText}</p>}
        </div>
      )
    }

    // Evergreen note
    const modDate = fileData.dates?.modified ?? getDate(cfg, fileData)

    const kept = new Set<string>()
    for (const f of allFiles) {
      if ((f.text ?? "").trim().length < MIN_STUB_CHARS) continue
      if (f.slug) kept.add(simplifySlug(f.slug as FullSlug))
    }

    const neighbors = new Set<string>()
    for (const link of fileData.links ?? []) {
      if (link !== simpleSlug && kept.has(link)) neighbors.add(link)
    }
    for (const f of allFiles) {
      if (!f.slug) continue
      const other = simplifySlug(f.slug as FullSlug)
      if (other === simpleSlug || !kept.has(other)) continue
      if (f.links?.includes(simpleSlug)) neighbors.add(other)
    }
    const deg = neighbors.size

    return (
      <div class={classNames(displayClass, "garden-meta")}>
        <p class="garden-meta-row">
          <span class="garden-meta-badge">evergreen</span>
          {modDate && (
            <span>
              last tended <DateEl date={modDate} locale={cfg.locale} />
            </span>
          )}
          {deg > 0 && (
            <>
              <span class="garden-meta-sep" aria-hidden="true">
                ·
              </span>
              <span>
                {deg} {deg === 1 ? "connection" : "connections"}
              </span>
            </>
          )}
        </p>
      </div>
    )
  }

  GardenMeta.css = style

  return GardenMeta
}) satisfies QuartzComponentConstructor
