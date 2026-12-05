import { useState } from 'react'

type FilterTab = 'All' | 'Pending Approvals' | 'Reports' | 'System Alerts'

const tabs: FilterTab[] = ['All', 'Pending Approvals', 'Reports', 'System Alerts']

const NotificationFilterTabs = () => {
  const [activeTab, setActiveTab] = useState<FilterTab>('All')

  return (
    <div className="bg-white p-2 rounded-xl border border-slate-200 flex items-center gap-1 mb-8 shadow-sm overflow-x-auto">
      {tabs.map((tab) => (
        <button
          key={tab}
          onClick={() => setActiveTab(tab)}
          style={{
            backgroundColor: activeTab === tab ? '#1B4332' : '',
            color: activeTab === tab ? 'white' : '#64748b',
          }}
          className="px-6 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-all duration-200"
          onMouseEnter={(e) => {
            if (activeTab !== tab) {
              e.currentTarget.style.backgroundColor = '#d1fae5'
              e.currentTarget.style.color = '#1B4332'
            }
          }}
          onMouseLeave={(e) => {
            if (activeTab !== tab) {
              e.currentTarget.style.backgroundColor = ''
              e.currentTarget.style.color = '#64748b'
            }
          }}
        >
          {tab}
        </button>
      ))}
    </div>
  )
}

export default NotificationFilterTabs