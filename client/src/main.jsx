import React from "react";
import ReactDOM from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import App from "./App";
import { store } from "./redux/store";
import { TenantBrandProvider } from "./context/TenantBrandContext";
import ErrorBoundary from "./components/common/ErrorBoundary";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <BrowserRouter>
      <TenantBrandProvider>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
        <Toaster
          position="bottom-right"
          toastOptions={{
            duration: 3500,
            style: { fontFamily: "Inter, Poppins, sans-serif", borderRadius: "12px" },
          }}
        />
      </TenantBrandProvider>
    </BrowserRouter>
  </Provider>
);
