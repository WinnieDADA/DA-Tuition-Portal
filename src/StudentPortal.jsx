import { useState } from "react";
import { User, Lock, LogIn, BookOpen, Loader2 } from "lucide-react";

export default function StudentPortal() {
  const [roomCode, setRoomCode] = useState("");
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [loginStatus, setLoginStatus] = useState("idle");

  const handleRoomCode = (e) => {
    let val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (val.length > 4) val = val.slice(0, 4);
    setRoomCode(val);
  };

  const handleLogin = (e) => {
    e.preventDefault();
    if (loginStatus !== "idle") return;
    setLoginStatus("loading");
    setTimeout(() => {
      setLoginStatus("success");
    }, 1500);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm mx-auto bg-white border border-slate-200 rounded-xl shadow-md p-6 flex flex-col items-center">
        {/* Branding Header */}
        <div className="mb-6 flex flex-col items-center">
          <BookOpen size={32} className="text-blue-600 mb-1" />
          <h1 className="text-2xl font-extrabold text-blue-700 tracking-tight">
            DA Tuition
          </h1>
          <span className="text-xs text-slate-400 font-medium mt-0.5">
            Student Portal
          </span>
        </div>

        {/* Main Content */}
        {loginStatus === "success" ? (
          <div className="flex flex-col items-center text-center py-10">
            <User size={36} className="text-blue-600 mb-2" />
            <h2 className="text-lg font-bold text-blue-700 mb-2">
              Welcome back, Student!
            </h2>
            <p className="text-slate-500 mb-3">Loading your quiz...</p>
            <Loader2 className="animate-spin text-blue-400 mx-auto" size={28} />
          </div>
        ) : (
          <form
            className="w-full flex flex-col gap-5"
            autoComplete="off"
            onSubmit={handleLogin}
          >
            {/* Room Code */}
            <label className="flex flex-col gap-2">
              <span className="text-slate-600 text-sm font-medium flex items-center gap-1">
                <Lock size={16} className="text-blue-500" />
                Room Code
              </span>
              <input
                type="text"
                inputMode="text"
                pattern="[A-Za-z0-9]{4}"
                value={roomCode}
                maxLength={4}
                placeholder="E.g., AB12"
                onChange={handleRoomCode}
                required
                className="input input-bordered border-slate-200 rounded-lg px-3 py-2.5 text-lg font-mono tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-blue-400 transition"
                style={{ letterSpacing: "0.3em" }}
              />
            </label>
            {/* Student Email / ID */}
            <label className="flex flex-col gap-2">
              <span className="text-slate-600 text-sm font-medium flex items-center gap-1">
                <User size={16} className="text-blue-500" />
                Student Email / ID
              </span>
              <input
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="your.email@student.edu.au"
                autoComplete="username"
                required
                className="input input-bordered border-slate-200 rounded-lg px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-blue-400 transition"
              />
            </label>
            {/* Password */}
            <label className="flex flex-col gap-2">
              <span className="text-slate-600 text-sm font-medium flex items-center gap-1">
                <Lock size={16} className="text-blue-500" />
                Password
              </span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                autoComplete="current-password"
                required
                className="input input-bordered border-slate-200 rounded-lg px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-blue-400 transition"
              />
            </label>

            {/* Join Session Button */}
            <button
              type="submit"
              disabled={loginStatus === "loading"}
              className={`mt-2 flex items-center justify-center gap-2 w-full bg-blue-600 text-white text-lg font-semibold rounded-lg py-3 shadow hover:bg-blue-700 active:bg-blue-800 transition ${
                loginStatus === "loading" ? "opacity-70 cursor-not-allowed" : ""
              }`}
            >
              {loginStatus === "loading" ? (
                <>
                  <Loader2 className="animate-spin" size={20} />
                  Authenticating...
                </>
              ) : (
                <>
                  <LogIn size={20} />
                  Join Session
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}