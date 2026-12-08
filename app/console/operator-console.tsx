"use client";

import { useEffect } from "react";
import "./console.css";
import OperatorConsoleMarkup from "./operator-console-markup";

export default function OperatorConsole(){
  useEffect(()=>{
    let active=true;
    import("./operator-controller.js").catch(error=>{
      if(active) console.error("Could not initialize the Node Agent operator interface.",error);
    });
    return ()=>{active=false;};
  },[]);
  return <OperatorConsoleMarkup/>;
}
