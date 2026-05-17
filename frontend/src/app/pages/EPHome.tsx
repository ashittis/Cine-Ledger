import { useNavigate } from "react-router";
import { Plus } from "lucide-react";

interface Request {
  id: string;
  description: string;
  amount: number;
  status: "Submitted" | "Under Review" | "Approved" | "Sent Back";
  timestamp: string;
  currentStep: number;
}

const mockRequests: Request[] = [
  {
    id: "1",
    description: "Camera equipment rental",
    amount: 45000,
    status: "Under Review",
    timestamp: "2 hours ago",
    currentStep: 2,
  },
  {
    id: "2",
    description: "Location permit fees",
    amount: 12500,
    status: "Approved",
    timestamp: "5 hours ago",
    currentStep: 4,
  },
  {
    id: "3",
    description: "Catering for crew (Day 3)",
    amount: 8500,
    status: "Submitted",
    timestamp: "Yesterday",
    currentStep: 1,
  },
  {
    id: "4",
    description: "Transportation - Van hire",
    amount: 15000,
    status: "Sent Back",
    timestamp: "Yesterday",
    currentStep: 0,
  },
];

const statusColors = {
  Submitted: "bg-[#0F62FE]",
  "Under Review": "bg-[#F59E0B]",
  Approved: "bg-[#16A34A]",
  "Sent Back": "bg-[#DC2626]",
};

export function EPHome() {
  const navigate = useNavigate();
  const pendingCount = mockRequests.filter(
    (r) => r.status === "Submitted" || r.status === "Under Review"
  ).length;

  return (
    <div className="min-h-screen bg-white max-w-[390px] mx-auto">
      {/* Top Strip */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-border">
        <div>
          <div className="text-[13px] text-muted-foreground">Project</div>
          <div className="font-medium">Midnight Dreams</div>
        </div>
        <div className="w-10 h-10 bg-primary rounded-full flex items-center justify-center text-white font-medium">
          RA
        </div>
      </div>

      {/* Main Content */}
      <div className="px-4 py-6">
        {/* Greeting */}
        <div className="mb-6">
          <h1 className="text-[28px] font-semibold">Good morning, Raj</h1>
          <p className="text-[15px] text-muted-foreground mt-1">
            You have {pendingCount} requests pending approval
          </p>
        </div>

        {/* Hero CTA Card */}
        <button
          onClick={() => navigate("/ep/new")}
          className="w-full bg-primary text-white rounded-xl p-5 mb-6 hover:opacity-90 transition-opacity text-left"
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Plus className="w-5 h-5" />
                <span className="font-semibold">New Requirement</span>
              </div>
              <p className="text-[13px] opacity-90">For tomorrow's shoot</p>
            </div>
            <div className="w-8 h-8 bg-white/20 rounded-full flex items-center justify-center">
              →
            </div>
          </div>
        </button>

        {/* Request Stack */}
        <div className="space-y-3">
          {mockRequests.map((request) => (
            <div
              key={request.id}
              onClick={() => navigate(`/request/${request.id}`)}
              className="relative bg-white border border-border rounded-lg p-4 hover:shadow-md transition-shadow cursor-pointer"
            >
              {/* 4px status stripe */}
              <div
                className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-lg ${
                  statusColors[request.status]
                }`}
              ></div>

              <div className="pl-2">
                <div className="flex items-start justify-between mb-2">
                  <div className="flex-1">
                    <h3 className="font-medium text-[15px] mb-1">
                      {request.description}
                    </h3>
                    <div className="text-[24px] font-semibold tabular-nums">
                      ₹{request.amount.toLocaleString("en-IN")}
                    </div>
                  </div>
                </div>

                {/* Mini dot timeline */}
                <div className="flex items-center gap-1 mb-2">
                  {[0, 1, 2, 3].map((step) => (
                    <div key={step} className="flex items-center">
                      <div
                        className={`w-2 h-2 rounded-full ${
                          step < request.currentStep
                            ? "bg-[#16A34A]"
                            : step === request.currentStep
                            ? "bg-[#0F62FE]"
                            : "bg-gray-300"
                        }`}
                      ></div>
                      {step < 3 && (
                        <div
                          className={`w-3 h-0.5 ${
                            step < request.currentStep
                              ? "bg-[#16A34A]"
                              : "bg-gray-300"
                          }`}
                        ></div>
                      )}
                    </div>
                  ))}
                  <span className="ml-2 text-[11px] text-muted-foreground uppercase tracking-wide">
                    EP → Cashier → Accountant → Owner
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-muted-foreground">
                    {request.timestamp}
                  </span>
                  <span
                    className={`text-[12px] font-semibold px-3 py-1 rounded-full ${
                      statusColors[request.status]
                    } text-white`}
                  >
                    {request.status}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
