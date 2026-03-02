import React from 'react'

const notificationModal = () => {

  const notifMessage = [
    {
      message: "1 new post is waiting for approval",
      time:"2m ago"
    },
    {
      message: "A post has been flagged for inappropriate content",
      time:"15m ago" 
    },
    {
      message: "A post has been flagged for inappropriate content",
      time:"1h ago" 
    },
    {
      message: "A post has been flagged f ",
      time:"1h ago" 
    }
  ] 

  return (
    <main className=' right-5 absolute z-1 top-10'>
      <div className=' rounded-xl me-5 bg-white shadow-2xl px-5 py-5'>
        <header className='flex flex-col-2 justify-between pt-2'>
          <h1 className='font-medium text-lg'>Notifications</h1>
          <p className='text-slate-500 text-sm'>Mark all as read</p>
        </header>
        {notifMessage.map((item, index) => (
          <div className='mt-3 flex flex-col-2 ' key={index}>
              <span className='bg-amber-600 rounded-full size-3 mt-2 mr-2'></span>
              <p className='flex flex-col gap-1'>
                <hr className='opacity-10'/>

                {item.message} 
                <span className='text-slate-300'>{item.time}</span>
              </p>
          </div>
        ))}
        <hr className=' mt-3 opacity-10'/>
        <footer className='flex justify-center py-3'>
          <a href="#" className='font-medium'>View All</a>
        </footer>
      </div>  
    </main>
  )
}

export default notificationModal
