import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
// @ts-ignore
import script from "./scripts/trailMap.inline"
import style from "./styles/trailMap.scss"
import { classNames } from "../util/lang"

export default (() => {
  const TrailMap: QuartzComponent = ({ displayClass }: QuartzComponentProps) => {
    return (
      <div class={classNames(displayClass, "trail-map")}>
        <div class="trail-map-container"></div>
        <div class="trail-map-legend" aria-hidden="true">
          <span class="trail-legend-item">
            <svg width="10" height="10" viewBox="0 0 10 10">
              <circle cx="5" cy="5" r="3.2" fill="currentColor" opacity="0.75" />
            </svg>
            evergreen
          </span>
          <span class="trail-legend-item">
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect
                x="2.2"
                y="2.2"
                width="5.6"
                height="5.6"
                transform="rotate(45 5 5)"
                fill="none"
                stroke="currentColor"
                stroke-width="1.35"
              />
            </svg>
            blog
          </span>
        </div>
        <button
          type="button"
          class="trail-sample-btn"
          title="Sample the next step in the typical set"
        >
          sample →
        </button>
      </div>
    )
  }

  TrailMap.css = style
  TrailMap.afterDOMLoaded = script

  return TrailMap
}) satisfies QuartzComponentConstructor
