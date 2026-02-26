// src/App.tsx
import { Routes, Route } from "react-router-dom";
import Login from "./pages/login";
import Home from "../src/pages/home";
import "./output.css";

function App() {
  return (
    <Routes>
      {/* default route = login */}
      <Route path="/" element={<Login />} />

      {/* dashboard home */}
      <Route path="/home" element={<Home />} />
    </Routes>
  );
}

export default App;
