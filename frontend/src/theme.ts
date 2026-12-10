import { createTheme } from "@mui/material/styles";

export const makeTheme = (mode: "light" | "dark") =>
  createTheme({
    palette: {
      mode,
      primary: { main: "#4f46e5" },
      secondary: { main: "#0ea5e9" },
      background:
        mode === "dark"
          ? { default: "#0b1020", paper: "#121a2f" }
          : { default: "#f4f6fb", paper: "#ffffff" },
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: "Inter, 'Segoe UI', Roboto, sans-serif",
      h4: { fontWeight: 700 },
      h5: { fontWeight: 700 },
      h6: { fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiCard: { defaultProps: { variant: "outlined" } },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiTextField: { defaultProps: { size: "small", fullWidth: true } },
    },
  });
