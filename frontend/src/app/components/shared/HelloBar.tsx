import { useAuth } from "@/app/context/AuthContext";

export function HelloBar() {
  const { user } = useAuth();
  const firstName = user?.name?.split(" ")[0] ?? "there";
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateStr = new Date().toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });

  return (
    <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#0052CC] to-[#2563EB] px-7 py-6 flex items-center justify-between min-h-[110px]">
      <div className="relative z-10">
        <p className="text-white/70 text-sm font-medium">{dateStr}</p>
        <h1 className="text-white text-2xl font-semibold mt-1">
          {greeting}, {firstName}
        </h1>
      </div>
      {/* Decorative circles */}
      <div className="absolute right-0 top-0 h-full w-72 overflow-hidden pointer-events-none">
        <svg viewBox="0 0 288 110" className="h-full w-full" fill="white" opacity="0.07">
          <circle cx="240" cy="55"  r="110" />
          <circle cx="170" cy="5"   r="75" />
          <circle cx="270" cy="105" r="85" />
          <circle cx="140" cy="90"  r="55" />
        </svg>
      </div>
    </div>
  );
}
