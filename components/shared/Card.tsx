import React from "react";

interface CardProps {
  children: React.ReactNode;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export const Card: React.FC<CardProps> = ({
  children,
  title,
  subtitle,
  action,
  className = "",
  bodyClassName = "",
}) => {
  return (
    <div
      className={`bg-card text-card-foreground rounded-2xl border border-border shadow-xs overflow-hidden transition-shadow hover:shadow-sm ${className}`}
    >
      {(title || action) && (
        <div className="px-6 py-4 border-b border-border/70 flex items-center justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base md:text-[18px] font-bold text-foreground leading-tight">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={`p-6 ${bodyClassName}`}>{children}</div>
    </div>
  );
};
