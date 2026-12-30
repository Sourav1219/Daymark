import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"
import { cn } from "@/lib/utils"

type WelcomeAvatarProps = {
  alt?: string
  className?: string
}

export function WelcomeAvatar({
  alt = "Traketo fox illustration",
  className,
}: WelcomeAvatarProps) {
  return (
    <div
      aria-hidden={alt ? undefined : true}
      aria-label={alt || undefined}
      className={cn("grid w-full max-w-[5.6rem] place-items-center", className)}
      role={alt ? "img" : undefined}
    >
      <div className="[zoom:0.5]">
        <CompanionFigure />
      </div>
    </div>
  )
}
