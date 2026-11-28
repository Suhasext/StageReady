export function Btn({
  variant = 'primary',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'danger' | 'plain' }) {
  const styles = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700',
    danger: 'bg-rose-600 text-white hover:bg-rose-700',
    plain: 'border border-slate-400 text-slate-800 hover:bg-slate-100',
  }
  return (
    <button
      type="button"
      {...props}
      className={`rounded-lg px-4 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${styles[variant]} ${props.className ?? ''}`}
    />
  )
}
