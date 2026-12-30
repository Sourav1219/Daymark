import face from "@/features/authentication/ui/welcome/companion-figure.module.css"
import figure from "@/features/authentication/ui/welcome/splash-hero.module.css"
import type { CompletionReaction } from "./completion-reaction"
import styles from "./completion-fox.module.css"

// Each track uses milliseconds from the same confirmation, so the paws,
// expression and props stay in sync even when the task list re-renders.
type Pose = [at: number, transform: string, opacity?: number, easing?: string]
const still = "translate(0,0)"
const out = "cubic-bezier(.2,.8,.32,1)"
const down = "cubic-bezier(.6,0,1,1)"

export function playReaction(root: HTMLElement, reaction: CompletionReaction) {
  if (!root.animate) return
  const animations: Animation[] = []
  function track(className: string | undefined, ...poses: Pose[]) {
    if (!className) return
    const start = poses[0]![0]
    const duration = poses.at(-1)![0] - start
    const frames = poses.map(
      ([time, transform, opacity = 1, easing = "ease-in-out"]) => ({
        offset: (time - start) / duration,
        transform,
        opacity,
        easing,
      }),
    )
    for (const el of root.querySelectorAll("." + className)) {
      animations.push(
        el.animate(frames, { delay: start, duration, fill: "both" }),
      )
    }
  }

  const jump = reaction === "jump"
  const clap = reaction === "clap"
  const wink = reaction === "wink"
  const star = reaction === "star"
  const body: Pose[] = []
  const head: Pose[] = []

  if (jump) {
    body.push(
      [620, "translateY(9px) scale(1.08,.89)", 1, down],
      [720, "scale(.97,1.06)", 1, out],
      [1015, "translate(-7px,-65px)", 1, down],
      [1320, still],
      [1410, "translateY(8px) scale(1.06,.91)"],
      [1550, still],
    )
    head.push(
      [700, "rotate(0deg)"],
      [1015, "rotate(-8deg)"],
      [1390, "rotate(3deg)"],
    )
    track(
      figure.scarf,
      [690, "rotate(-7deg)"],
      [1040, "rotate(10deg)"],
      [1340, "rotate(-7deg)"],
    )
    track(
      figure.leftPaw,
      [710, "rotate(-17deg)"],
      [1015, "rotate(-40deg)"],
      [1320, "rotate(-17deg)"],
    )
    track(
      figure.rightPaw,
      [710, "rotate(14deg)"],
      [1015, "rotate(30deg)"],
      [1320, "rotate(14deg)"],
    )
    track(
      styles.landing,
      [1300, "scale(1.3,.2)", 0],
      [1400, "scale(2,.3)", 0.62],
      [1580, "scale(2.6,.37)", 0],
    )
  } else if (clap) {
    body.push(
      [715, "translateY(-13px)"],
      [840, "translateY(-9px)"],
      [956, "translateY(-13px)"],
      [1160, "translateY(-9px)"],
      [1260, "translateY(-13px)"],
      [1510, still],
    )
    head.push(
      [780, "rotate(3deg)"],
      [947, "rotate(-2deg)"],
      [1090, "rotate(3deg)"],
    )
  } else if (wink) {
    body.push(
      [910, "translate(8px,-7px)"],
      [1160, "translate(8px,-7px)"],
      [1550, still],
    )
    head.push(
      [910, "rotate(14deg)"],
      [1160, "rotate(14deg)"],
      [1550, "rotate(-2deg)"],
    )
  } else if (star) {
    body.push(
      [820, "translateX(4px)"],
      [915, "translateY(9px) scale(1.04,.95)"],
      [1050, still],
      [1220, "translateY(4px)"],
      [1350, still],
    )
    head.push(
      [670, "rotate(-8deg)"],
      [860, "rotate(-8deg)"],
      [960, "rotate(2deg)"],
      [1150, "rotate(-3deg)"],
    )
    track(
      figure.gaze,
      [450, still],
      [690, "translate(-3px,-6px)"],
      [1050, "translate(-3px,-6px)"],
      [1210, still],
    )
    track(
      styles.star,
      [397, "translate(-72px,-48px) rotate(-64deg) scale(.34)", 0],
      [610, "translate(-37px,-36px) rotate(-31deg)", 1, down],
      [835, "translate(6px,0)", 1, out],
      [990, "translate(12px,-23px) rotate(14deg)", 1, down],
      [1140, still],
      [1220, "translateY(4px) rotate(-6deg) scale(1.05,.94)"],
      [1470, still],
      [1725, "translate(13px,-51px) rotate(30deg) scale(.28)", 0],
    )
  } else {
    body.push(
      [920, "translate(-4px,-23px)"],
      [1090, "translate(-4px,-21px)"],
      [1250, "translate(-4px,-23px)"],
      [1420, "translate(-4px,-22px)"],
      [1710, still],
    )
    head.push(
      [920, "rotate(-10deg)"],
      [1090, "rotate(-7deg)"],
      [1360, "rotate(-10deg)"],
    )
    track(
      styles.heart,
      [540, "translateY(19px) scale(0)", 0],
      [910, "rotate(-6deg) scale(.88)"],
      [965, "scale(.98)"],
      [1090, "rotate(-6deg) scale(.88)"],
      [1275, "rotate(-2deg) scale(.95)"],
      [1420, "rotate(-6deg) scale(.88)"],
      [1710, "translateY(19px) scale(0)", 0],
    )
    track(
      styles.leftHeart,
      [770, "scale(.5)", 0],
      [1100, "translate(-8px,-33px) rotate(-22deg) scale(1.24)"],
      [1440, "translate(-16px,-66px) rotate(-30deg) scale(.75)", 0],
    )
    track(
      styles.rightHeart,
      [980, "scale(.5)", 0],
      [1310, "translate(8px,-33px) rotate(22deg)"],
      [1650, "translate(17px,-66px) rotate(32deg) scale(.75)", 0],
    )
  }

  track(
    styles.fox,
    [90, "translateY(155px)"],
    [500, "translateY(-7px) scaleY(1.025)"],
    ...body,
    [1740, still],
    [2080, "translateY(157px)"],
  )
  track(
    figure.headGroup,
    [330, still],
    [510, "rotate(-3deg)"],
    ...head,
    [1670, "rotate(2deg)"],
    [1880, still],
  )
  track(
    figure.tail,
    [260, "rotate(-31deg)"],
    [540, "rotate(-46deg)"],
    [900, "rotate(-21deg)"],
    [1250, "rotate(-45deg)"],
    [1540, "rotate(-21deg)"],
    [1900, "rotate(-36deg)"],
  )
  track(
    figure.leftEar,
    [380, "rotate(-15deg)"],
    [565, "rotate(-29deg)"],
    [790, "rotate(-14deg)"],
    [1030, "rotate(-9deg)"],
    [1300, "rotate(-15deg)"],
  )
  track(
    figure.rightEar,
    [440, "rotate(16deg) scaleX(-1)"],
    [630, "rotate(28deg) scaleX(-1)"],
    [910, "rotate(16deg) scaleX(-1)"],
    [1060, "rotate(7deg) scaleX(-1)"],
    [1250, wink ? "rotate(31deg) scaleX(-1)" : "rotate(20deg) scaleX(-1)"],
    [1520, "rotate(16deg) scaleX(-1)"],
  )

  const smileAt = star ? 1170 : wink ? 750 : reaction === "hug" ? 870 : 700
  const eyes = wink ? ":last-child" : ""
  const openAgain: Pose[] = wink
    ? [
        [1210, "scaleY(.1)", 0],
        [1370, still],
      ]
    : []
  const relax: Pose[] = wink
    ? [
        [1210, still],
        [1340, "scaleY(.1)", 0],
      ]
    : []
  track(
    figure.eye + ":not(." + face.happyEye + ")" + eyes,
    [smileAt - 70, still],
    [smileAt, "scaleY(.1)", 0],
    ...openAgain,
  )
  track(
    face.happyEye + eyes,
    [smileAt - 10, "scaleY(.1)", 0],
    [smileAt + 70, still],
    ...relax,
  )
  if (wink)
    track(face.happyEye + ":first-child", [0, still, 0], [2080, still, 0])
  track(
    figure.smile + ":not(." + face.happySmile + ")",
    [smileAt - 50, still],
    [smileAt, still, 0],
    ...openAgain,
  )
  track(
    face.happySmile,
    [smileAt - 40, "scaleY(.2)", 0],
    [smileAt + 50, still],
    ...relax,
  )

  for (const side of [-1, 1]) {
    const hand: Pose[] = []
    if (jump) {
      hand.push(
        [710, still, 1, out],
        [
          1015,
          `translate(${side * 16 - 7}px,-95px) rotate(${side * 31}deg)`,
          1,
          down,
        ],
        [1320, still],
      )
    } else if (clap) {
      const apart = `translate(${side * 7}px,-23px)`
      const together = `translate(${-side * 28}px,-29px) rotate(${side * 57}deg)`
      hand.push(
        [645, apart],
        [770, together],
        [810, together],
        [940, apart],
        [1060, together],
        [1130, together],
        [1330, apart],
        [1510, still],
      )
    } else if (reaction === "hug") {
      const squeeze = `translate(${-side * 22 - 4}px,-23px) rotate(${side * 43}deg) scale(.88)`
      const rest = `translate(${-side * 20 - 4}px,-21px) rotate(${side * 43}deg) scale(.88)`
      hand.push(
        [915, rest],
        [970, squeeze],
        [1090, rest],
        [1275, squeeze],
        [1420, rest],
        [1710, still],
      )
    }
    track(
      side < 0 ? styles.leftHand : styles.rightHand,
      [330, "translateY(-7px) scale(.7)", 0],
      [540, still],
      ...hand,
      [1720, still],
      [1860, "translateY(-6px) scale(.75)", 0],
    )
    if (jump || star) {
      const at = (jump ? 700 : 1070) + (side > 0 ? 100 : 0)
      track(
        side < 0 ? styles.sparkLeft : styles.sparkRight,
        [at, "scale(.2)", 0],
        [
          at + 305,
          `translateY(${jump ? -28 : -12}px) scale(${side < 0 ? 1.1 : 0.83}) rotate(45deg)`,
        ],
        [at + 630, "scale(.2) rotate(90deg)", 0],
      )
    }
  }
  if (clap || wink) {
    const rays: Pose[] = (clap ? [700, 995] : [735]).flatMap<Pose>((at) => [
      [at, "scale(.35)", 0],
      [at + 112, "translateX(7px)"],
      [at + (clap ? 251 : 465), "translateX(16px) scale(.65)", 0],
    ])
    track(styles.raysRight, ...rays)
    if (clap) track(styles.raysLeft, ...rays)
  }
  track(
    styles.shadow,
    [330, still, 0],
    [550, still, 0.75],
    [1015, jump ? "scaleX(.38)" : still, jump ? 0.34 : 0.75],
    [1330, still, 0.75],
    [1800, still, 0.75],
    [1970, still, 0],
  )

  const visibility = root.animate([{ opacity: 1 }, { opacity: 1 }], 2080)
  const cancel = () => {
    visibility.cancel()
    animations.forEach((animation) => animation.cancel())
  }
  visibility.onfinish = cancel
  return cancel
}
