import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { pathToRoot, resolveRelative, FullSlug } from "../util/path"
import { classNames } from "../util/lang"
import style from "./styles/topNav.scss"

export default (() => {
  const TopNav: QuartzComponent = ({ fileData, displayClass }: QuartzComponentProps) => {
    const homeHref = pathToRoot(fileData.slug!)
    const blogHref = resolveRelative(fileData.slug!, "blog/index" as FullSlug)

    return (
      <div class={classNames(displayClass, "top-nav-wrapper")}>
        <nav class="top-nav" aria-label="Primary">
          <a href={homeHref} class="top-nav-home internal" data-no-popover="true">
            the typical set
          </a>
          <div class="top-nav-actions">
            <a href={blogHref} class="top-nav-link internal" data-no-popover="true">
              blog
            </a>
          </div>
        </nav>
      </div>
    )
  }

  TopNav.css = style

  return TopNav
}) satisfies QuartzComponentConstructor
