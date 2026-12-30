import type { ComponentType, SVGProps } from "react"

type IconProps = SVGProps<SVGSVGElement>
type TabIcon = ComponentType<IconProps>

/** Solar draws at 1.5; a touch heavier keeps it clear at bar size. */
const outlineWidth = 1.7

function Frame({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      height="24"
      viewBox="0 0 24 24"
      width="24"
      {...props}
    >
      {children}
    </svg>
  )
}

function Outline({ children, ...props }: IconProps) {
  return (
    <Frame {...props}>
      <g
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={outlineWidth}
      >
        {children}
      </g>
    </Frame>
  )
}

// Only the checklist uses Solar by 480 Design (CC BY 4.0, credited on About).
// https://www.figma.com/community/file/1166831539721848736
function ChecklistOutline(props: IconProps) {
  return (
    <Outline {...props}>
      <path d="M12 22C7.28595 22 4.92893 22 3.46447 20.5355C2 19.0711 2 16.714 2 12C2 7.28595 2 4.92893 3.46447 3.46447C4.92893 2 7.28595 2 12 2C16.714 2 19.0711 2 20.5355 3.46447C22 4.92893 22 7.28595 22 12C22 16.714 22 19.0711 20.5355 20.5355C19.0711 22 16.714 22 12 22Z" />
      <path d="M6 15.8L7.14286 17L10 14" />
      <path d="M6 8.8L7.14286 10L10 7" />
      <path d="M13 9L18 9" />
      <path d="M13 16L18 16" />
    </Outline>
  )
}

function ChecklistSolid(props: IconProps) {
  return (
    <Frame {...props}>
      <path
        clipRule="evenodd"
        d="M3.46447 3.46447C2 4.92893 2 7.28595 2 12C2 16.714 2 19.0711 3.46447 20.5355C4.92893 22 7.28595 22 12 22C16.714 22 19.0711 22 20.5355 20.5355C22 19.0711 22 16.714 22 12C22 7.28595 22 4.92893 20.5355 3.46447C19.0711 2 16.714 2 12 2C7.28595 2 4.92893 2 3.46447 3.46447ZM10.5431 7.51724C10.8288 7.2173 10.8172 6.74256 10.5172 6.4569C10.2173 6.17123 9.74256 6.18281 9.4569 6.48276L7.14286 8.9125L6.5431 8.28276C6.25744 7.98281 5.78271 7.97123 5.48276 8.2569C5.18281 8.54256 5.17123 9.01729 5.4569 9.31724L6.59976 10.5172C6.74131 10.6659 6.9376 10.75 7.14286 10.75C7.34812 10.75 7.5444 10.6659 7.68596 10.5172L10.5431 7.51724ZM13 8.25C12.5858 8.25 12.25 8.58579 12.25 9C12.25 9.41422 12.5858 9.75 13 9.75H18C18.4142 9.75 18.75 9.41422 18.75 9C18.75 8.58579 18.4142 8.25 18 8.25H13ZM10.5431 14.5172C10.8288 14.2173 10.8172 13.7426 10.5172 13.4569C10.2173 13.1712 9.74256 13.1828 9.4569 13.4828L7.14286 15.9125L6.5431 15.2828C6.25744 14.9828 5.78271 14.9712 5.48276 15.2569C5.18281 15.5426 5.17123 16.0173 5.4569 16.3172L6.59976 17.5172C6.74131 17.6659 6.9376 17.75 7.14286 17.75C7.34812 17.75 7.5444 17.6659 7.68596 17.5172L10.5431 14.5172ZM13 15.25C12.5858 15.25 12.25 15.5858 12.25 16C12.25 16.4142 12.5858 16.75 13 16.75H18C18.4142 16.75 18.75 16.4142 18.75 16C18.75 15.5858 18.4142 15.25 18 15.25H13Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </Frame>
  )
}

// The four navigation icons share their geometry between states. Keep
// the secondary fill relative to currentColor so the timer ring can tint it.
const softFill = { fill: "currentColor", fillOpacity: 0.14 }
const house =
  "M2.2 10.8Q2.2 8.6 4 7.2L9.45 2.98Q12 1 14.55 2.98L20 7.2Q21.8 8.6 21.8 10.8V17.5Q21.8 22 17.3 22H6.7Q2.2 22 2.2 17.5Z"
const door = "M9.3 22v-6.1a2.7 2.7 0 0 1 5.4 0V22"
const hands = "M12 9v4.5l3.2 1.9"
const bowl = "M6 4h12v5a6 6 0 0 1-12 0Z"
const trophyFrame =
  "M6 6H2.4q0 6.4 5 6.4M18 6h3.6q0 6.4-5 6.4M12 15v5M7.8 21h8.4"
const shoulders =
  "M4.5 19c0-3 3-5 7.5-5s7.5 2 7.5 5c0 1.6-1.2 2.3-3.1 2.3H7.6c-1.9 0-3.1-.7-3.1-2.3Z"

function HomeOutline(props: IconProps) {
  return (
    <Outline {...props}>
      <g strokeWidth={1.9} transform="translate(1 1) scale(.91667)">
        <path d={house} {...softFill} />
        <path d={door} />
      </g>
    </Outline>
  )
}

function HomeSolid(props: IconProps) {
  return (
    <Frame {...props}>
      <path d={house} fill="currentColor" />
      <path d={door} fill="white" />
    </Frame>
  )
}

function StopwatchOutline(props: IconProps) {
  return (
    <Outline {...props}>
      <circle cx="12" cy="13.5" r="8.25" {...softFill} strokeWidth={1.9} />
      <path d={`M9.5 2h5${hands}`} strokeWidth={1.9} />
    </Outline>
  )
}

function StopwatchSolid(props: IconProps) {
  return (
    <Outline {...props}>
      <path d="M9.5 2h5" strokeWidth={1.9} />
      <circle cx="12" cy="13.5" r="9.2" fill="currentColor" stroke="none" />
      <path d={hands} stroke="white" strokeWidth={1.9} />
    </Outline>
  )
}

function TrophyOutline(props: IconProps) {
  return (
    <Outline {...props}>
      <path d={bowl} {...softFill} strokeWidth={1.85} />
      <path d={trophyFrame} strokeWidth={1.85} />
    </Outline>
  )
}

function TrophySolid(props: IconProps) {
  return (
    <Outline {...props}>
      <path d={bowl} fill="currentColor" strokeWidth={1.85} />
      <path d={trophyFrame} strokeWidth={1.85} />
    </Outline>
  )
}

function UserOutline(props: IconProps) {
  return (
    <Outline {...props}>
      <circle cx="12" cy="7" r="4.2" {...softFill} strokeWidth={1.9} />
      <path d={shoulders} {...softFill} strokeWidth={1.9} />
    </Outline>
  )
}

function UserSolid(props: IconProps) {
  return (
    <Outline {...props}>
      <circle cx="12" cy="7" r="4.2" fill="currentColor" strokeWidth={1.9} />
      <path d={shoulders} fill="currentColor" strokeWidth={1.9} />
    </Outline>
  )
}

/** Outline and solid icon for each bottom bar tab, by its href. */
export const tabIcons: Readonly<
  Record<string, Readonly<{ outline: TabIcon; solid: TabIcon }>>
> = {
  "/profile": { outline: UserOutline, solid: UserSolid },
  "/progress": { outline: TrophyOutline, solid: TrophySolid },
  "/quests": { outline: ChecklistOutline, solid: ChecklistSolid },
  "/timer": { outline: StopwatchOutline, solid: StopwatchSolid },
  "/today": { outline: HomeOutline, solid: HomeSolid },
}
