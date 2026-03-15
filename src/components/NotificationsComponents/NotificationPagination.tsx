import { useState } from 'react'

interface NotificationPaginationProps {
  totalPages?: number
}

const NotificationPagination = ({ totalPages = 5 }: NotificationPaginationProps) => {
  const [currentPage, setCurrentPage] = useState(1)

  const visiblePages = [1, 2, 3, 4]

  return (
    <div className="mt-12 flex justify-center">
      <nav className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shadow-sm">
        {/* Prev */}
        <button
          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
          disabled={currentPage === 1}
          className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-[#1B4332] hover:bg-slate-50 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <span className="material-icons">chevron_left</span>
        </button>

        {/* Pages 1 2 3 4 */}
        {visiblePages.map((page) => (
          <button
            key={page}
            onClick={() => setCurrentPage(page)}
            style={{
              backgroundColor: currentPage === page ? '#1B4332' : '',
              color: currentPage === page ? 'white' : '#475569',
              borderRadius: '0.5rem',
            }}
            className="w-10 h-10 flex items-center justify-center text-sm rounded-md transition-colors font-medium"
            onMouseEnter={(e) => {
              if (currentPage !== page) {
                e.currentTarget.style.backgroundColor = '#d1fae5'
                e.currentTarget.style.color = '#1B4332'
              }
            }}
            onMouseLeave={(e) => {
              if (currentPage !== page) {
                e.currentTarget.style.backgroundColor = ''
                e.currentTarget.style.color = '#475569'
              }
            }}
          >
            {page}
          </button>
        ))}

        {/* Ellipsis */}
        <span className="w-10 h-10 flex items-center justify-center text-slate-400">...</span>

        {/* Last page */}
        <button
          onClick={() => setCurrentPage(totalPages)}
          style={{
            backgroundColor: currentPage === totalPages ? '#1B4332' : '',
            color: currentPage === totalPages ? 'white' : '#475569',
            borderRadius: '0.5rem',
          }}
          className="w-10 h-10 flex items-center justify-center text-sm rounded-md transition-colors font-medium"
          onMouseEnter={(e) => {
            if (currentPage !== totalPages) {
              e.currentTarget.style.backgroundColor = '#d1fae5'
              e.currentTarget.style.color = '#1B4332'
            }
          }}
          onMouseLeave={(e) => {
            if (currentPage !== totalPages) {
              e.currentTarget.style.backgroundColor = ''
              e.currentTarget.style.color = '#475569'
            }
          }}
        >
          {totalPages}
        </button>

        {/* Next */}
        <button
          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
          disabled={currentPage === totalPages}
          className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-[#1B4332] hover:bg-slate-50 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <span className="material-icons">chevron_right</span>
        </button>
      </nav>
    </div>
  )
}

export default NotificationPagination