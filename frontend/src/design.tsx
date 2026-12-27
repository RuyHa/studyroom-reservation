import { forwardRef, useId, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import tokens from '../design/tokens.json'

type Native<T extends keyof React.JSX.IntrinsicElements> = ComponentPropsWithoutRef<T>
type Control = { large?: boolean; error?: string }
type Tone = 'neutral' | 'success' | 'warning' | 'error'
type ActionProps = Native<'button'> & {
  variant?: 'secondary' | 'primary' | 'danger'
  busy?: boolean
  large?: boolean
  selected?: boolean
}

export const Action = forwardRef<HTMLButtonElement, ActionProps>(function Action(
  {
    variant = 'secondary',
    type = 'button',
    busy,
    disabled,
    selected,
    large,
    children,
    className = '',
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={busy || disabled}
      aria-busy={busy}
      aria-pressed={selected}
      className={`action ${variant} ${large ? 'large' : ''} ${className}`}
      {...props}
    >
      {busy ? '처리 중…' : children}
    </button>
  )
})

function useField({
  error,
  large,
  className,
  'aria-describedby': hint,
  'aria-invalid': invalid,
}: Control & React.AriaAttributes & { className?: string }) {
  const id = useId()
  return {
    attrs: {
      className: `field ${large ? 'large' : ''} ${className || ''}`,
      'aria-invalid': error ? true : invalid,
      'aria-describedby': error ? [hint, id].filter(Boolean).join(' ') : hint,
    },
    message: error ? (
      <small className="field-error" role="alert" id={id}>
        {error}
      </small>
    ) : null,
  }
}

export const TextInput = forwardRef<HTMLInputElement, Native<'input'> & Control>(function TextInput(
  { error, large, ...props },
  ref,
) {
  const { attrs, message } = useField({ ...props, error, large })
  return (
    <>
      <input ref={ref} {...props} {...attrs} />
      {message}
    </>
  )
})
export const Picker = forwardRef<HTMLSelectElement, Native<'select'> & Control>(function Picker(
  { error, large, ...props },
  ref,
) {
  const { attrs, message } = useField({ ...props, error, large })
  return (
    <>
      <select ref={ref} {...props} {...attrs} />
      {message}
    </>
  )
})

export function Card({
  as: Tag = 'section',
  className = '',
  ...props
}: Native<'section'> & {
  as?: 'div' | 'section' | 'article' | 'aside'
}) {
  return <Tag className={'panel ' + className} {...props} />
}
export function Status({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={'badge ' + tone}>{children}</span>
}
export function Type({
  as: Tag = 'p',
  scale,
  ...props
}: Native<'p'> & {
  as?: 'p' | 'h1' | 'h2' | 'h3' | 'span'
  scale: keyof typeof tokens.type
}) {
  return <Tag data-type={scale} {...props} />
}
export function Icon({
  size = 'medium',
  children,
  ...props
}: Native<'svg'> & {
  size?: keyof typeof tokens.icon
}) {
  return (
    <svg
      aria-hidden="true"
      width={tokens.icon[size]}
      height={tokens.icon[size]}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  )
}

// One mobile action per screen. On short viewports the action stays in the reading flow.
export function BookingAction({ children }: { children: ReactNode }) {
  return <div className="booking-action">{children}</div>
}
