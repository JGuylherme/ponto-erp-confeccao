import { Check } from "lucide-react";

export function Toast({ children }) {
  return (
    <div className="toast">
      <span>
        <Check size={14} />
      </span>
      {children}
    </div>
  );
}
