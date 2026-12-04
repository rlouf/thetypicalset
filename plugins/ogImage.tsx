import fs from "node:fs/promises"
import path from "node:path"
import sharp from "sharp"
import satori, { SatoriOptions } from "satori"
import readingTime from "reading-time"
import { QuartzEmitterPlugin } from "../quartz/plugins/types"
import { CustomOgImagesEmitterName } from "../quartz/plugins/emitters/ogImage"
import { i18n } from "../quartz/i18n"
import { FullSlug, isAbsoluteURL, QUARTZ } from "../quartz/util/path"
import { BuildCtx } from "../quartz/util/ctx"
import { QuartzPluginData } from "../quartz/plugins/vfile"
import { write } from "../quartz/plugins/emitters/helpers"
import { formatDate } from "../quartz/components/Date"

const WIDTH = 1200
const HEIGHT = 630

async function fetchGoogleFontTtf(
  rawFontName: string,
  weight: 400 | 600,
): Promise<Buffer> {
  const fontName = rawFontName.replaceAll(" ", "+")
  const cacheDir = path.join(QUARTZ, ".quartz-cache", "fonts")
  const cachePath = path.join(cacheDir, `${fontName}-${weight}.ttf`)

  try {
    return await fs.readFile(cachePath)
  } catch {
    // fetch from Google Fonts and cache locally
  }

  const cssRes = await fetch(
    `https://fonts.googleapis.com/css2?family=${fontName}:wght@${weight}`,
  )
  const css = await cssRes.text()
  const match = /url\((https:\/\/fonts\.gstatic\.com\/s\/.*?\.(?:ttf|otf))\)/.exec(css)
  if (!match) {
    throw new Error(`Could not resolve font URL for ${rawFontName} (${weight})`)
  }

  const fontRes = await fetch(match[1])
  const buf = Buffer.from(await fontRes.arrayBuffer())
  await fs.mkdir(cacheDir, { recursive: true })
  await fs.writeFile(cachePath, buf)
  return buf
}

async function loadFonts(): Promise<SatoriOptions["fonts"]> {
  const [serifReg, serifSemi, monoReg] = await Promise.all([
    fetchGoogleFontTtf("Source Serif 4", 400),
    fetchGoogleFontTtf("Source Serif 4", 600),
    fetchGoogleFontTtf("IBM Plex Mono", 400),
  ])
  return [
    { name: "Source Serif 4", data: serifReg, weight: 400, style: "normal" },
    { name: "Source Serif 4", data: serifSemi, weight: 600, style: "normal" },
    { name: "IBM Plex Mono", data: monoReg, weight: 400, style: "normal" },
  ]
}

function hashSlug(slug: string): number {
  let h = 2166136261
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function titleFontSize(title: string): number {
  if (title.length <= 24) return 72
  if (title.length <= 46) return 60
  if (title.length <= 74) return 50
  return 42
}

function buildEyebrow(fileData: QuartzPluginData, locale: string): string {
  const slug = fileData.slug ?? ""
  if (slug === "index") return "DIGITAL GARDEN & ESSAYS"

  const isBlog = slug.startsWith("blog/")
  const parts: string[] = [isBlog ? "ESSAY" : "NOTE"]

  if (isBlog && fileData.dates?.created) {
    parts.push(formatDate(fileData.dates.created, locale as any).toUpperCase())
  } else if (fileData.text) {
    const mins = Math.max(1, Math.round(readingTime(fileData.text).minutes))
    parts.push(`${mins} MIN READ`)
  }

  return parts.join("  ·  ")
}

export async function renderCardPng(
  opts: {
    slug: string
    title: string
    eyebrow: string
    siteTitle: string
    domain: string
  },
  fonts: SatoriOptions["fonts"],
): Promise<Buffer> {
  const { slug, title, eyebrow, siteTitle, domain } = opts

  // Deterministic angle along the left-facing arc of the typical-set shell (142°..218°)
  const h = hashSlug(slug)
  const angleDeg = 142 + (h % 77)
  const rad = (angleDeg * Math.PI) / 180
  const cx = 1110
  const cy = 315
  const r = 248
  const dotX = Math.round(cx + r * Math.cos(rad))
  const dotY = Math.round(cy + r * Math.sin(rad))

  // Two subtle muted companion nodes on the outer shell
  const a1 = ((angleDeg - 28) * Math.PI) / 180
  const a2 = ((angleDeg + 31) * Math.PI) / 180
  const n1x = Math.round(cx + r * Math.cos(a1))
  const n1y = Math.round(cy + r * Math.sin(a1))
  const n2x = Math.round(cx + r * Math.cos(a2))
  const n2y = Math.round(cy + r * Math.sin(a2))

  // An inner faint constellation node connected gently to the sample point
  const innerR = 166
  const a3 = ((angleDeg + 12) * Math.PI) / 180
  const n3x = Math.round(cx + innerR * Math.cos(a3))
  const n3y = Math.round(cy + innerR * Math.sin(a3))

  const tSize = titleFontSize(title)

  const element = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: `${WIDTH}px`,
        height: `${HEIGHT}px`,
        backgroundColor: "#FFFFFF",
        padding: "58px 74px 52px 74px",
        position: "relative",
        overflow: "hidden",
        fontFamily: "Source Serif 4",
      }}
    >
      {/* Background typical-set shell & constellation arc on the right edge */}
      <svg
        width={WIDTH}
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
        }}
      >
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="#F4F6F9"
          strokeWidth="44"
        />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="#D7DCE4"
          strokeWidth="1.75"
        />
        <circle
          cx={cx}
          cy={cy}
          r={innerR}
          fill="none"
          stroke="#EBEEF3"
          strokeWidth="1.25"
          strokeDasharray="4 7"
        />
        <line
          x1={n3x}
          y1={n3y}
          x2={dotX}
          y2={dotY}
          stroke="#E74C3C"
          strokeOpacity="0.28"
          strokeWidth="1.5"
        />
        <line
          x1={n1x}
          y1={n1y}
          x2={n3x}
          y2={n3y}
          stroke="#DCE0E7"
          strokeWidth="1.25"
        />
        <circle cx={n1x} cy={n1y} r="4.5" fill="#C7CDD6" />
        <circle cx={n2x} cy={n2y} r="4" fill="#D2D7DF" />
        <circle cx={n3x} cy={n3y} r="4" fill="#D2D7DF" />
        <circle
          cx={dotX}
          cy={dotY}
          r="11.5"
          fill="#E74C3C"
          stroke="#FFFFFF"
          strokeWidth="4"
        />
      </svg>

      {/* Top eyebrow */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
        }}
      >
        <div
          style={{
            width: "8px",
            height: "8px",
            borderRadius: "9999px",
            backgroundColor: "#E74C3C",
          }}
        />
        <div
          style={{
            fontFamily: "IBM Plex Mono",
            fontSize: "15px",
            letterSpacing: "0.14em",
            color: "#767676",
          }}
        >
          {eyebrow}
        </div>
      </div>

      {/* Title only */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          maxWidth: "740px",
          marginTop: "-8px",
        }}
      >
        <div
          style={{
            fontFamily: "Source Serif 4",
            fontWeight: 600,
            fontSize: `${tSize}px`,
            lineHeight: 1.13,
            letterSpacing: "-0.02em",
            color: "#222222",
          }}
        >
          {title}
        </div>
      </div>

      {/* Bottom editorial bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid #ECEFF4",
          paddingTop: "22px",
          width: "740px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <svg width="26" height="26" viewBox="0 0 512 512">
            <circle cx="256" cy="256" r="176" fill="none" stroke="#333333" strokeWidth="34" />
            <circle cx="256" cy="256" r="20" fill="#B8B8B8" />
            <circle
              cx="380"
              cy="132"
              r="72"
              fill="#E74C3C"
              stroke="#FFFFFF"
              strokeWidth="24"
            />
          </svg>
          <div
            style={{
              fontFamily: "Source Serif 4",
              fontWeight: 400,
              fontSize: "21px",
              color: "#333333",
            }}
          >
            {siteTitle}
          </div>
        </div>
        <div
          style={{
            fontFamily: "IBM Plex Mono",
            fontSize: "15px",
            color: "#888888",
          }}
        >
          {domain}
        </div>
      </div>
    </div>
  )

  const svg = await satori(element, {
    width: WIDTH,
    height: HEIGHT,
    fonts,
  })

  return sharp(Buffer.from(svg))
    .png({ compressionLevel: 9, palette: true, quality: 92 })
    .toBuffer()
}

async function emitCard(
  ctx: BuildCtx,
  fileData: QuartzPluginData,
  fonts: SatoriOptions["fonts"],
) {
  const cfg = ctx.cfg.configuration
  const slug = fileData.slug!
  const titleSuffix = cfg.pageTitleSuffix ?? ""
  const title =
    (fileData.frontmatter?.title ?? i18n(cfg.locale).propertyDefaults.title) + titleSuffix
  const eyebrow = buildEyebrow(fileData, cfg.locale)

  const png = await renderCardPng(
    {
      slug,
      title,
      eyebrow,
      siteTitle: cfg.pageTitle,
      domain: cfg.baseUrl ?? "thetypicalset.com",
    },
    fonts,
  )

  return write({
    ctx,
    content: png,
    slug: `${slug}-og-image` as FullSlug,
    ext: ".png",
  })
}

export const TypicalSetOgImages: QuartzEmitterPlugin = () => ({
  // Reuse Quartz's expected emitter name so Head.tsx defers og:image tags to us
  name: CustomOgImagesEmitterName,
  getQuartzComponents() {
    return []
  },
  async *emit(ctx, content, _resources) {
    const fonts = await loadFonts()
    const files = content
      .map(([, vfile]) => vfile.data)
      .filter((d) => d.frontmatter?.socialImage === undefined)

    const batchSize = 8
    for (let i = 0; i < files.length; i += batchSize) {
      const batch = files.slice(i, i + batchSize)
      const paths = await Promise.all(batch.map((d) => emitCard(ctx, d, fonts)))
      for (const p of paths) {
        yield p
      }
    }
  },
  async *partialEmit(ctx, _content, _resources, changeEvents) {
    const fonts = await loadFonts()
    for (const changeEvent of changeEvents) {
      if (!changeEvent.file) continue
      if (changeEvent.file.data.frontmatter?.socialImage !== undefined) continue
      if (changeEvent.type === "add" || changeEvent.type === "change") {
        yield await emitCard(ctx, changeEvent.file.data, fonts)
      }
    }
  },
  externalResources: (ctx) => {
    const baseUrl = ctx.cfg.configuration.baseUrl
    if (!baseUrl) return {}

    return {
      additionalHead: [
        (pageData) => {
          const isRealFile = pageData.filePath !== undefined
          let userDefined = pageData.frontmatter?.socialImage
          if (userDefined) {
            userDefined = isAbsoluteURL(userDefined)
              ? userDefined
              : `https://${baseUrl}/static/${userDefined}`
          }

          const generated = isRealFile
            ? `https://${baseUrl}/${pageData.slug!}-og-image.png`
            : undefined
          const fallback = `https://${baseUrl}/static/og-image.png`
          const ogImagePath = userDefined ?? generated ?? fallback

          return (
            <>
              {!userDefined && (
                <>
                  <meta property="og:image:width" content={String(WIDTH)} />
                  <meta property="og:image:height" content={String(HEIGHT)} />
                </>
              )}
              <meta property="og:image" content={ogImagePath} />
              <meta property="og:image:url" content={ogImagePath} />
              <meta name="twitter:image" content={ogImagePath} />
              <meta property="og:image:type" content="image/png" />
            </>
          )
        },
      ],
    }
  },
})
