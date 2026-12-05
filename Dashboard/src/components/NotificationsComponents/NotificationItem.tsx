export interface NotificationItemProps {
  iconColor?: string
  icon: string
  title: string
  description: string
  time: string
  actionLabel: string
  actionHref?: string
  isUnread?: boolean
  isRead?: boolean
}

const NotificationItem = ({
  iconColor,
  icon,
  title,
  description,
  time,
  actionLabel,
  actionHref = '#',
  isUnread = false,
  isRead = false,
}: NotificationItemProps) => {
  return (
    <div
      style={{ opacity: isRead ? 0.7 : 1 }}
      className="bg-white rounded-xl p-5 shadow-sm flex items-start gap-4 hover:shadow-md transition-shadow"
    >
      <div className="shrink-0 w-10 h-10 flex items-center justify-center">
        <span className="material-icons text-4xl" style={{ color: iconColor, fontSize: '1.7rem' }}>{icon}</span>
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          {isUnread && (
            <span
              className="inline-block w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: '#D97706' }}
              title="Unread"
            />
          )}
          <h3 className="text-base font-bold text-slate-900 leading-snug">{title}</h3>
        </div>

        <p className="text-sm text-slate-600 mt-1">{description}</p>

        <div className="mt-3 flex items-center gap-4">
          <span className="text-xs text-slate-400 font-medium">{time}</span>
          <a
            href={actionHref}
            className="text-xs font-bold text-[#1B4332] hover:underline uppercase tracking-wider"
          >
            {actionLabel}
          </a>
        </div>
      </div>
    </div>
  )
}

export default NotificationItem