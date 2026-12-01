import React from "react";

interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  helperText?: string;
}

export const FormInput = React.forwardRef<HTMLInputElement, FormInputProps>(
  ({ label, error, helperText, className = "", id, ...props }, ref) => {
    const inputId = id || label.toLowerCase().replace(/\s+/g, "-");

    return (
      <div className="w-full space-y-1.5">
        <label
          htmlFor={inputId}
          className="block text-[13px] font-semibold text-foreground"
        >
          {label} {props.required && <span className="text-destructive">*</span>}
        </label>
        <input
          id={inputId}
          ref={ref}
          suppressHydrationWarning
          aria-invalid={Boolean(error)}
          className={`w-full h-10 px-3.5 text-sm bg-card text-foreground border rounded-xl shadow-xs transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-3 disabled:bg-muted disabled:cursor-not-allowed disabled:opacity-60 ${
            error
              ? "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20"
              : "border-input focus-visible:border-ring focus-visible:ring-ring/25"
          } ${className}`}
          {...props}
        />
        {error ? (
          <p role="alert" className="mt-1 text-xs font-medium text-destructive">{error}</p>
        ) : helperText ? (
          <p className="mt-1 text-xs text-muted-foreground">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

FormInput.displayName = "FormInput";
