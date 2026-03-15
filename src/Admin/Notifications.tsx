import NotificationFilterTabs from '../components/NotificationsComponents/NotificationFilterTabs'
import NotificationList from '../components/NotificationsComponents/NotificationList'
import NotificationPagination from '../components/NotificationsComponents/NotificationPagination'

const Notifications = () => {
  return (
    <div className="max-w-6xl mx-auto p-6 md:p-8" style={{ backgroundColor: '#EEF8F5', minHeight: '100%' }}>
      <div className="flex flex-row justify-between items-center gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-[#1B4332]">All Notifications</h1>
          <p className="text-[#476C61] mt-1">
            Manage and respond to system alerts and user activities.
          </p>
        </div>
        <div className="flex gap-3 ml-auto shrink-0">
          <button className="flex items-center gap-2 bg-white border border-slate-200 text-slate-600 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors shadow-sm">
            Mark all as read
          </button>
          <button className="flex items-center gap-2 bg-slate-100 text-slate-600 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-200 transition-colors">
            Clear all
          </button>
        </div>
      </div>

      <NotificationFilterTabs />
      <NotificationList />
      <NotificationPagination totalPages={5} />
    </div>
  )
}

export default Notifications