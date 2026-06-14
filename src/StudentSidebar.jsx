import { LayoutDashboard, LogOut, Award } from "lucide-react";

export default function StudentSidebar({ onLogout }) {
  return (
    <div className="w-24 bg-white border-r border-slate-200 flex flex-col items-center py-8 min-h-screen shadow-sm z-10 relative">
      
      {/* Logo */}
      <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center text-white mb-8 shadow-md">
        <span className="font-black text-xl">📐</span>
      </div>

      {/* Main Nav */}
      <nav className="flex-1 flex flex-col gap-4 w-full px-4">
        <button className="w-full aspect-square flex flex-col items-center justify-center gap-1 bg-blue-50 text-blue-600 rounded-2xl transition-all border border-blue-100">
          <LayoutDashboard size={24} />
          <span className="text-[10px] font-black uppercase tracking-wider mt-1">Dojo</span>
        </button>
        
        {/* Coming Soon Feature */}
        <button className="w-full aspect-square flex flex-col items-center justify-center gap-1 text-slate-300 hover:bg-slate-50 hover:text-slate-500 rounded-2xl transition-all" title="Coming Soon">
          <Award size={24} />
          <span className="text-[10px] font-bold uppercase tracking-wider mt-1">Ranks</span>
        </button>
      </nav>

      {/* Logout */}
      {onLogout && (
        <div className="px-4 w-full mt-auto">
          <button
            onClick={onLogout}
            title="Sign out"
            className="w-full aspect-square flex items-center justify-center text-slate-400 hover:bg-rose-50 hover:text-rose-600 rounded-2xl transition-all"
          >
            <LogOut size={20} />
          </button>
        </div>
      )}

    </div>
  );
}