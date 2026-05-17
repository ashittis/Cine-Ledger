import { useNavigate, useParams } from "react-router";
import { ArrowLeft, FileText, Send } from "lucide-react";
import { useState } from "react";

interface AuditEntry {
  time: string;
  avatar: string;
  action: string;
}

const mockAuditTrail: AuditEntry[] = [
  { time: "Today, 2:45 PM", avatar: "RA", action: "Request created" },
  { time: "Today, 3:12 PM", avatar: "AN", action: "Payment details added" },
  { time: "Today, 3:45 PM", avatar: "AN", action: "Submitted to Accountant" },
  { time: "Today, 4:20 PM", avatar: "SK", action: "Approved and forwarded to Owner" },
];

interface Comment {
  id: string;
  author: string;
  avatar: string;
  time: string;
  message: string;
}

const mockComments: Comment[] = [
  {
    id: "1",
    author: "Sangeeta Kumar",
    avatar: "SK",
    time: "Today, 4:20 PM",
    message: "Verified invoice against quote. All amounts match. Approved.",
  },
  {
    id: "2",
    author: "Anita Nair",
    avatar: "AN",
    time: "Today, 3:45 PM",
    message: "Payment proof attached. Vendor confirmed receipt.",
  },
];

export function RequestDetail() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [newComment, setNewComment] = useState("");

  const handleBack = () => {
    navigate(-1);
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Top Bar */}
      <div className="border-b border-border px-6 py-4">
        <div className="flex items-center gap-4">
          <button
            onClick={handleBack}
            className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center">
            <h1 className="text-[20px] font-semibold tracking-tight">ProdFlow</h1>
            <div className="w-16 h-0.5 bg-accent ml-2"></div>
          </div>
        </div>
      </div>

      {/* Centered Column */}
      <div className="max-w-[900px] mx-auto px-6 py-8">
        {/* Breadcrumb */}
        <div className="text-[13px] text-muted-foreground mb-6">
          <span className="hover:text-foreground cursor-pointer">Midnight Dreams</span>
          <span className="mx-2">/</span>
          <span className="hover:text-foreground cursor-pointer">Requests</span>
          <span className="mx-2">/</span>
          <span className="text-foreground">#{id}</span>
        </div>

        {/* Item Name */}
        <h2 className="text-[32px] font-semibold leading-tight mb-3">
          Camera equipment rental
        </h2>

        {/* Amount */}
        <div className="inline-block mb-6">
          <div className="text-[48px] font-semibold tabular-nums">
            ₹{(45000).toLocaleString("en-IN")}
          </div>
          <div className="h-1 bg-accent rounded-full mt-1"></div>
        </div>

        {/* Metadata Chips */}
        <div className="flex items-center gap-2 mb-8">
          <span className="px-3 py-1.5 bg-primary/10 text-primary rounded-full text-[13px] font-medium">
            Equipment
          </span>
          <span className="px-3 py-1.5 bg-gray-100 text-muted-foreground rounded-full text-[13px]">
            Bank Transfer
          </span>
          <span className="px-3 py-1.5 bg-[#16A34A]/10 text-[#16A34A] rounded-full text-[13px] font-medium">
            Approved
          </span>
        </div>

        {/* Horizontal Stepper */}
        <div className="bg-gray-50 border border-border rounded-lg p-6 mb-8">
          <div className="flex items-center justify-between relative">
            {/* Progress Line */}
            <div className="absolute top-5 left-0 right-0 h-0.5 bg-gray-300"></div>
            <div
              className="absolute top-5 left-0 h-0.5 bg-[#16A34A] transition-all"
              style={{ width: "75%" }}
            ></div>

            {/* Steps */}
            {[
              { label: "EP", name: "Raj Arora", status: "done" },
              { label: "Cashier", name: "Anita Nair", status: "done" },
              { label: "Accountant", name: "Sangeeta K.", status: "done" },
              { label: "Owner", name: "Vikram M.", status: "current" },
            ].map((step, index) => (
              <div key={index} className="flex flex-col items-center relative z-10">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-medium mb-2 ${
                    step.status === "done"
                      ? "bg-[#16A34A] text-white"
                      : step.status === "current"
                      ? "bg-primary text-white ring-4 ring-primary/20"
                      : "bg-gray-300 text-gray-600"
                  }`}
                >
                  {step.label === "EP" || step.label === "Owner"
                    ? step.label.substring(0, 2)
                    : step.label.substring(0, 2).toUpperCase()}
                </div>
                <div className="text-[12px] font-medium text-center">{step.label}</div>
                <div className="text-[11px] text-muted-foreground text-center">
                  {step.name}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Two-Column Body */}
        <div className="grid grid-cols-2 gap-6 mb-8">
          {/* Left - Fact Sheet */}
          <div className="space-y-5">
            <h3 className="text-[16px] font-semibold mb-4">Details</h3>

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                Vendor
              </div>
              <div className="text-[15px] font-medium">Cine Rentals Inc</div>
            </div>

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                Invoice Number
              </div>
              <div className="text-[15px] font-mono">INV-2401</div>
            </div>

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                Invoice Date
              </div>
              <div className="text-[15px]">May 14, 2026</div>
            </div>

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                Requested By
              </div>
              <div className="text-[15px]">Raj Arora (Executive Producer)</div>
            </div>

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                Processed By
              </div>
              <div className="text-[15px]">Anita Nair (Cashier)</div>
            </div>
          </div>

          {/* Right - Inline PDF */}
          <div>
            <h3 className="text-[16px] font-semibold mb-4">Invoice</h3>
            <div className="bg-gray-50 rounded-lg border border-border flex items-center justify-center p-12">
              <div className="text-center">
                <FileText className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
                <p className="text-[14px] text-muted-foreground">Invoice Document</p>
                <p className="text-[13px] text-muted-foreground mt-1 font-mono">
                  INV-2401.pdf
                </p>
                <button className="mt-4 px-4 py-2 text-[13px] text-primary border border-primary rounded-lg hover:bg-primary hover:text-white transition-colors">
                  View Full Size
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Audit Trail */}
        <div className="border border-border rounded-lg p-6 mb-8">
          <h3 className="text-[16px] font-semibold mb-5">Audit Trail</h3>
          <div className="space-y-4">
            {mockAuditTrail.map((entry, index) => (
              <div key={index} className="flex items-start gap-4">
                <div className="text-[13px] text-muted-foreground w-32 flex-shrink-0">
                  {entry.time}
                </div>
                <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center text-white text-[12px] font-medium flex-shrink-0">
                  {entry.avatar}
                </div>
                <div className="text-[14px] flex-1">{entry.action}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Comments Thread */}
        <div className="border border-border rounded-lg p-6">
          <h3 className="text-[16px] font-semibold mb-5">Comments</h3>

          <div className="space-y-5 mb-6">
            {mockComments.map((comment) => (
              <div key={comment.id} className="flex gap-3">
                <div className="w-9 h-9 bg-primary rounded-full flex items-center justify-center text-white text-[13px] font-medium flex-shrink-0">
                  {comment.avatar}
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[14px] font-medium">{comment.author}</span>
                    <span className="text-[12px] text-muted-foreground">
                      {comment.time}
                    </span>
                  </div>
                  <p className="text-[14px] text-muted-foreground">{comment.message}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Add Comment */}
          <div className="flex gap-3">
            <div className="w-9 h-9 bg-gray-300 rounded-full flex items-center justify-center text-white text-[13px] font-medium flex-shrink-0">
              YOU
            </div>
            <div className="flex-1 flex gap-2">
              <input
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 px-4 py-2 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary transition-all"
              />
              <button className="px-4 py-2 bg-primary text-white rounded-lg hover:opacity-90 transition-opacity">
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
