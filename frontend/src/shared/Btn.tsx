import { playSquishThock } from './sound'

/**
 * A squishy clay button. The look and the press physics live in theme.css (`.btn`). A click plays the squish thock,
 * and the ink-tick burst comes from the document-level listener in inkBurst.ts. A disabled button gets neither.
 * `quiet` skips the thock for controls that have their own sound, such as the slide buttons.
 */
export function Btn({
  variant = 'primary',
  size = 'md',
  quiet = false,
  onClick,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'danger' | 'plain'; size?: 'sm' | 'md' | 'lg'; quiet?: boolean }) {
  const sizeClass = size === 'lg' ? 'btn-lg' : size === 'sm' ? 'btn-sm' : ''
  return (
    <button
      type="button"
      {...props}
      onClick={(e) => {
        if (!quiet) playSquishThock()
        onClick?.(e)
      }}
      className={`btn btn-${variant} ${sizeClass} ${className ?? ''}`}
    />
  )
}
