import NotificationItem from './NotificationItem'
import type { NotificationItemProps } from './NotificationItem'

const notifications: NotificationItemProps[] = [
  {
    iconColor: '#16a34a',
    icon: 'check_circle',
    title: 'New recipe submission: Sinigang na Hipon',
    description: 'A new recipe has been submitted by @chef_lorene and is waiting for your review.',
    time: '10 mins ago',
    actionLabel: 'View Details',
    isUnread: true,
  },
  {
    iconColor: '#ea580c',
    icon: 'report_problem',
    title: 'User Report: Inappropriate Content',
    description: "User @cess_calo reported a comment on 'Adobo Chicken' for community guideline violations.",
    time: '45 mins ago',
    actionLabel: 'View Details',
    isUnread: true,
  },
  {
    iconColor: '#64748b',
    icon: 'settings',
    title: 'Weekly System Maintenance Complete',
    description: 'Scheduled database optimization was successful. No downtime was recorded during the process.',
    time: '3 hours ago',
    actionLabel: 'Log View',
    isRead: true,
  },
  {
    iconColor: '#4ade80',
    icon: 'check_circle',
    title: 'New recipe submission: Halo-Halo Special',
    description: 'Recipe submission by @sean_damasco is ready for processing.',
    time: 'Yesterday',
    actionLabel: 'View Details',
    isRead: true,
  },
  {
    iconColor: '#fb923c',
    icon: 'report_problem',
    title: 'Flagged Content: User Profile',
    description: 'Profile image of @ryan_de_guia was flagged for review by the automated filter.',
    time: 'Feb 24, 2026',
    actionLabel: 'Moderate',
    isRead: true,
  },
]

const NotificationList = () => {
  return (
    <div className="space-y-4">
      {notifications.map((notif, idx) => (
        <NotificationItem key={idx} {...notif} />
      ))}
    </div>
  )
}

export default NotificationList