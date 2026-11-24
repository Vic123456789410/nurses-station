import Sidebar from "./sidebar"

export default function PageShell({ children }) {
  return (
    <div className="min-h-screen bg-slate-100 flex">
      <Sidebar />
      <div className="flex-1 ml-56">
        {children}
      </div>
    </div>
  )
}