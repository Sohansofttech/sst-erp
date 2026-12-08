import React from "react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "danger" | "ghost";
  size?: "sm" | "md" | "lg" | "default";
  isLoading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = "primary",
  size = "default",
  isLoading = false,
  icon,
  className = "",
  disabled,
  ...props
}) => {
  const baseClasses =
    "sst-action-button inline-flex items-center justify-center font-semibold rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer text-[14px]";

  const variantClasses = {
    primary: "bg-[#F5A000] hover:bg-[#E09200] text-white shadow-md",
    secondary: "bg-[#123B5A] hover:bg-[#1B4D70] text-white shadow-md",
    outline: "border border-border bg-card/75 text-foreground hover:bg-muted/80 shadow-sm backdrop-blur-md",
    danger: "bg-rose-600 hover:bg-rose-700 text-white shadow-md",
    ghost: "border border-border/70 bg-card/55 text-muted-foreground hover:text-foreground hover:bg-card/80 shadow-sm backdrop-blur-md",
  };

  const sizeClasses = {
    default: "h-9 px-3.5 text-xs gap-1.5",
    sm: "h-8 px-3 text-xs gap-1.5",
    md: "h-9 px-4 text-sm gap-2",
    lg: "h-10 px-5 text-sm gap-2.5",
  };

  return (
    <button
      data-slot="button"
      data-variant={variant}
      data-size={size}
      suppressHydrationWarning
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <svg
          className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          ></circle>
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8H4z"
          ></path>
        </svg>
      ) : (
        icon && <span className="shrink-0">{icon}</span>
      )}
      <span>{children}</span>
    </button>
  );
};
