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
export function ChecklistOutline(props: IconProps) {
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
  "/timer": { outline: StopwatchOutline, solid: StopwatchSolid },
  "/today": { outline: HomeOutline, solid: HomeSolid },
}
