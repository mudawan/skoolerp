import type express from 'express';
import { ATTENDANCE_MARK_WINDOW_DAYS } from '../src/utils/attendance';

export function buildLegacyAttendanceHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <title>Skooler Fee Management System</title>
  <style>
    * {
      -webkit-box-sizing: border-box;
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif;
      font-size: 14px;
      line-height: 1.45;
      color: #0f172a;
      background-color: #f1f5f9;
      -webkit-text-size-adjust: 100%;
      -webkit-font-smoothing: antialiased;
    }
    button, input, select {
      font-family: inherit;
      font-size: 14px;
    }
    button {
      -webkit-appearance: none;
      appearance: none;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .hidden {
      display: none !important;
    }
    .mono {
      font-family: ui-monospace, Menlo, Monaco, Consolas, "Courier New", monospace;
    }

    /* ---------------- LOGIN VIEW (matches LoginView.tsx) ---------------- */
    #login-screen {
      min-height: 100vh;
      padding: 24px 16px;
      background-color: #0f172a;
      background-image: -webkit-linear-gradient(315deg, #020617 0%, #0f172a 55%, #042424 100%);
      background-image: linear-gradient(135deg, #020617 0%, #0f172a 55%, #042424 100%);
      color: #f1f5f9;
    }
    .login-wrap {
      max-width: 480px;
      margin: 24px auto;
    }
    .login-brand {
      text-align: center;
      margin-bottom: 22px;
    }
    .login-logo-box {
      width: 64px;
      height: 64px;
      margin: 0 auto 12px auto;
      background-color: #ffffff;
      border: 1px solid #99f6e4;
      -webkit-border-radius: 16px;
      border-radius: 16px;
      padding: 14px;
      box-shadow: 0 12px 24px rgba(0, 0, 0, 0.35);
    }
    .login-pill {
      display: inline-block;
      padding: 3px 12px;
      background-color: rgba(13, 148, 136, 0.16);
      border: 1px solid rgba(13, 148, 136, 0.45);
      color: #99f6e4;
      -webkit-border-radius: 999px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .login-title {
      margin: 8px 0 4px 0;
      font-size: 26px;
      font-weight: 800;
      color: #ffffff;
      letter-spacing: -0.02em;
    }
    .login-subtitle {
      margin: 0 auto;
      max-width: 380px;
      font-size: 12px;
      color: #94a3b8;
    }
    .login-card {
      background-color: #1e293b;
      border: 1px solid #334155;
      -webkit-border-radius: 22px;
      border-radius: 22px;
      padding: 24px;
      box-shadow: 0 20px 45px rgba(0, 0, 0, 0.45);
    }
    .login-card-head {
      background-color: #0f172a;
      border: 1px solid #334155;
      -webkit-border-radius: 14px;
      border-radius: 14px;
      padding: 8px 12px;
      margin-bottom: 20px;
      text-align: center;
      font-size: 12px;
      font-weight: 700;
      color: #ffffff;
    }
    .login-alert {
      margin-bottom: 16px;
      padding: 11px 13px;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      font-size: 12px;
      font-weight: 600;
    }
    .login-alert-error {
      background-color: rgba(244, 63, 94, 0.15);
      border: 1px solid rgba(244, 63, 94, 0.45);
      color: #fecdd3;
    }
    .login-alert-ok {
      background-color: rgba(16, 185, 129, 0.15);
      border: 1px solid rgba(16, 185, 129, 0.45);
      color: #a7f3d0;
    }
    .login-field {
      margin-bottom: 15px;
    }
    .login-label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: #cbd5e1;
      margin-bottom: 6px;
    }
    .login-input-wrap {
      position: relative;
    }
    .login-input-icon {
      position: absolute;
      left: 12px;
      top: 12px;
      width: 16px;
      height: 16px;
      color: #94a3b8;
      pointer-events: none;
    }
    .login-input {
      width: 100%;
      height: 42px;
      background-color: #0f172a;
      border: 1px solid #334155;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      padding: 9px 14px 9px 38px;
      color: #ffffff;
      font-size: 14px;
      font-weight: 500;
      -webkit-appearance: none;
    }
    .login-input:focus {
      outline: none;
      border-color: #0d9488;
    }
    .login-input-pw {
      padding-right: 60px;
    }
    .login-input-code {
      text-transform: uppercase;
      letter-spacing: 0.06em;
      font-weight: 700;
      font-size: 13px;
    }
    .pw-toggle {
      position: absolute;
      right: 6px;
      top: 6px;
      height: 30px;
      padding: 0 10px;
      border: 1px solid #334155;
      background-color: #1e293b;
      color: #cbd5e1;
      -webkit-border-radius: 8px;
      border-radius: 8px;
      font-size: 11px;
      font-weight: 600;
    }
    .login-hint {
      margin-top: 5px;
      font-size: 11px;
      color: #94a3b8;
    }
    .login-submit {
      width: 100%;
      height: 44px;
      margin-top: 6px;
      border: 0;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      background-color: #0d9488;
      color: #ffffff;
      font-size: 14px;
      font-weight: 700;
      box-shadow: 0 8px 18px rgba(0, 0, 0, 0.28);
    }
    .login-cancel {
      width: 100%;
      margin-top: 10px;
      padding: 8px;
      border: 0;
      background: transparent;
      color: #94a3b8;
      text-decoration: underline;
      font-size: 12px;
    }

    /* ---------------- APP SHELL (Sidebar + Header + Content) ---------------- */
    #app-screen {
      min-height: 100vh;
    }
    .mobile-bar {
      position: -webkit-sticky;
      position: sticky;
      top: 0;
      z-index: 30;
      background-color: #0f172a;
      color: #ffffff;
      border-bottom: 1px solid #1e293b;
      padding: 10px 14px;
      overflow: hidden;
    }
    .mobile-bar-left {
      float: left;
      max-width: 72%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mobile-bar-right {
      float: right;
    }
    .menu-btn {
      display: inline-block;
      vertical-align: middle;
      width: 36px;
      height: 36px;
      margin-right: 10px;
      padding: 7px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      -webkit-border-radius: 8px;
      border-radius: 8px;
      background-color: rgba(255, 255, 255, 0.08);
      color: #ffffff;
    }
    .mobile-school-name {
      display: inline-block;
      vertical-align: middle;
      font-size: 14px;
      font-weight: 700;
    }
    .mobile-signout-btn {
      height: 34px;
      padding: 0 12px;
      border: 1px solid rgba(244, 63, 94, 0.45);
      background-color: rgba(136, 19, 55, 0.35);
      color: #fda4af;
      -webkit-border-radius: 10px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 700;
    }
    .drawer-backdrop {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      left: 0;
      z-index: 40;
      background-color: rgba(15, 23, 42, 0.6);
    }
    .sidebar {
      position: fixed;
      top: 0;
      bottom: 0;
      left: -270px;
      width: 256px;
      z-index: 50;
      background-color: #0f172a;
      color: #f1f5f9;
      border-right: 1px solid #1e293b;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .sidebar.open {
      left: 0;
    }
    .sidebar-inner {
      padding: 14px 12px 24px 12px;
    }
    .sidebar-brand {
      padding: 4px 6px 14px 6px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      margin-bottom: 14px;
      overflow: hidden;
    }
    .sidebar-logo {
      float: left;
      width: 36px;
      height: 36px;
      margin-right: 10px;
      -webkit-border-radius: 10px;
      border-radius: 10px;
      background-color: #0d9488;
      color: #ffffff;
      text-align: center;
      line-height: 36px;
      overflow: hidden;
    }
    .sidebar-logo img {
      width: 100%;
      height: 100%;
      display: block;
    }
    .sidebar-school {
      overflow: hidden;
    }
    .sidebar-school-title {
      font-size: 13px;
      font-weight: 800;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sidebar-school-sub {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #94a3b8;
      margin-top: 2px;
    }
    .nav-section-label {
      padding: 0 10px;
      margin: 12px 0 6px 0;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #94a3b8;
    }
    .nav-btn {
      display: block;
      width: 100%;
      text-align: left;
      padding: 10px 12px;
      margin-bottom: 4px;
      border: 0;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      background: transparent;
      color: #cbd5e1;
      font-size: 13px;
      font-weight: 600;
    }
    .nav-btn.active {
      background-color: #0d9488;
      color: #ffffff;
      font-weight: 700;
    }
    .sidebar-user-box {
      margin-top: 20px;
      padding-top: 14px;
      border-top: 1px solid rgba(148, 163, 184, 0.16);
    }
    .user-card {
      padding: 10px;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      background-color: rgba(30, 41, 59, 0.75);
      border: 1px solid rgba(51, 65, 85, 0.7);
      margin-bottom: 10px;
    }
    .user-name {
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .user-meta {
      font-size: 11px;
      color: #94a3b8;
      margin-top: 2px;
    }
    .user-role {
      display: inline-block;
      margin-top: 6px;
      padding: 2px 7px;
      -webkit-border-radius: 5px;
      border-radius: 5px;
      background-color: rgba(99, 102, 241, 0.18);
      border: 1px solid rgba(99, 102, 241, 0.35);
      color: #c7d2fe;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .sidebar-signout {
      width: 100%;
      height: 36px;
      border: 1px solid rgba(153, 27, 27, 0.45);
      background-color: rgba(69, 10, 10, 0.45);
      color: #fda4af;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      font-size: 12px;
      font-weight: 700;
    }

    .main-area {
      padding: 16px;
      max-width: 1280px;
    }

    @media (min-width: 900px) {
      .mobile-bar {
        display: none;
      }
      .sidebar {
        left: 0;
      }
      .main-area {
        margin-left: 256px;
        padding: 24px 28px;
      }
    }

    /* ---------------- ATTENDANCE WORKSPACE (matches AttendanceView.tsx) ---------------- */
    .card {
      background-color: #ffffff;
      border: 1px solid #e2e8f0;
      -webkit-border-radius: 16px;
      border-radius: 16px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      margin-bottom: 18px;
    }
    .page-header {
      padding: 20px 22px;
    }
    .page-title {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      color: #0f172a;
    }
    .page-title-icon {
      display: inline-block;
      vertical-align: -3px;
      margin-right: 8px;
      color: #0d9488;
    }
    .page-subtitle {
      margin: 5px 0 0 0;
      font-size: 12px;
      color: #64748b;
    }
    .report-subtabs {
      margin-top: 12px;
      display: inline-block;
      background-color: #f1f5f9;
      border: 1px solid #e2e8f0;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      padding: 3px;
    }
    .subtab-btn {
      display: inline-block;
      padding: 6px 12px;
      margin-right: 2px;
      border: 0;
      background: transparent;
      color: #475569;
      -webkit-border-radius: 9px;
      border-radius: 9px;
      font-size: 12px;
      font-weight: 700;
    }
    .subtab-btn.active {
      background-color: #ffffff;
      color: #0f172a;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
    }

    .toolbar {
      padding: 14px 18px;
      border-bottom: 1px solid #e2e8f0;
    }
    .toolbar-item {
      display: inline-block;
      vertical-align: middle;
      margin-right: 10px;
      margin-bottom: 8px;
    }
    .field-box {
      display: inline-block;
      height: 36px;
      line-height: 34px;
      padding: 0 10px;
      background-color: #ffffff;
      border: 1px solid #cbd5e1;
      -webkit-border-radius: 10px;
      border-radius: 10px;
      font-size: 12px;
    }
    .field-label {
      color: #64748b;
      font-weight: 600;
      margin-right: 6px;
    }
    .field-select {
      border: 0;
      background: transparent;
      color: #0f172a;
      font-weight: 700;
      font-size: 13px;
      height: 32px;
    }
    .field-input {
      height: 36px;
      padding: 0 10px;
      border: 1px solid #cbd5e1;
      -webkit-border-radius: 10px;
      border-radius: 10px;
      background-color: #ffffff;
      color: #0f172a;
      font-size: 13px;
      font-weight: 600;
    }
    .btn {
      display: inline-block;
      vertical-align: middle;
      height: 36px;
      line-height: 34px;
      padding: 0 12px;
      border: 1px solid #cbd5e1;
      background-color: #ffffff;
      color: #334155;
      -webkit-border-radius: 11px;
      border-radius: 11px;
      font-size: 12px;
      font-weight: 700;
    }
    .btn-sm {
      height: 34px;
      line-height: 32px;
      padding: 0 10px;
    }
    .btn-primary {
      border-color: #0d9488;
      background-color: #0d9488;
      color: #ffffff;
    }
    .btn-danger {
      border-color: #fecdd3;
      background-color: #fff1f2;
      color: #be123c;
    }
    .search-wrap {
      position: relative;
      display: inline-block;
      min-width: 220px;
    }
    .search-input {
      width: 100%;
      padding-right: 30px;
    }
    .search-clear {
      position: absolute;
      right: 4px;
      top: 4px;
      width: 28px;
      height: 28px;
      border: 0;
      background: transparent;
      color: #64748b;
      font-weight: 700;
    }

    .chip {
      display: inline-block;
      padding: 3px 10px;
      margin-right: 6px;
      margin-bottom: 4px;
      -webkit-border-radius: 999px;
      border-radius: 999px;
      border: 1px solid #e2e8f0;
      font-size: 11px;
      font-weight: 700;
    }
    .chip-present { background-color: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .chip-absent  { background-color: #fff1f2; color: #be123c; border-color: #fecdd3; }
    .chip-late    { background-color: #fffbeb; color: #b45309; border-color: #fde68a; }
    .chip-leave   { background-color: #f0f9ff; color: #0369a1; border-color: #bae6fd; }
    .chip-muted   { background-color: #f1f5f9; color: #475569; border-color: #cbd5e1; }

    .banner {
      padding: 11px 18px;
      border-bottom: 1px solid #e2e8f0;
      font-size: 12px;
      font-weight: 600;
    }
    .banner-error {
      background-color: #fff1f2;
      border: 1px solid #fecdd3;
      color: #be123c;
      -webkit-border-radius: 12px;
      border-radius: 12px;
      margin-bottom: 14px;
    }
    .banner-amber { background-color: #fffbeb; border-bottom-color: #fde68a; color: #92400e; }
    .banner-sky   { background-color: #f0f9ff; border-bottom-color: #bae6fd; color: #075985; }
    .banner-slate { background-color: #f8fafc; border-bottom-color: #e2e8f0; color: #475569; }

    .table-scroll {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    table.att-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 13px;
      color: #334155;
    }
    table.att-table th {
      background-color: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
      padding: 11px 12px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
      white-space: nowrap;
    }
    table.att-table td {
      padding: 10px 12px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
    }
    table.att-table tr:hover td {
      background-color: #f8fafc;
    }
    .status-group {
      white-space: nowrap;
    }
    .st-btn {
      display: inline-block;
      min-width: 68px;
      height: 36px;
      line-height: 34px;
      padding: 0 11px;
      margin-right: 6px;
      margin-bottom: 3px;
      border: 1px solid #cbd5e1;
      background-color: #ffffff;
      color: #475569;
      -webkit-border-radius: 9px;
      border-radius: 9px;
      font-size: 12px;
      font-weight: 700;
      text-align: center;
    }
    .st-Present { background-color: #059669; border-color: #059669; color: #ffffff; }
    .st-Absent  { background-color: #e11d48; border-color: #e11d48; color: #ffffff; }
    .st-Late    { background-color: #f59e0b; border-color: #f59e0b; color: #ffffff; }
    .st-Leave   { background-color: #0284c7; border-color: #0284c7; color: #ffffff; }

    .save-bar {
      position: -webkit-sticky;
      position: sticky;
      bottom: 0;
      z-index: 20;
      padding: 12px 18px;
      background-color: #ffffff;
      border-top: 1px solid #e2e8f0;
      -webkit-border-bottom-left-radius: 16px;
      -webkit-border-bottom-right-radius: 16px;
      border-bottom-left-radius: 16px;
      border-bottom-right-radius: 16px;
    }
    .save-status {
      display: inline-block;
      vertical-align: middle;
      margin-left: 12px;
      font-size: 12px;
      font-weight: 700;
    }
    .text-amber { color: #d97706; }
    .text-emerald { color: #047857; }
    .text-rose { color: #e11d48; }
    .text-right { text-align: right; }
    .text-center { text-align: center; }

    .missed-box {
      border-top: 1px solid #e2e8f0;
    }
    .missed-head {
      padding: 11px 16px;
      background-color: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
      font-size: 12px;
      font-weight: 700;
      color: #1e293b;
    }
    .missed-list {
      padding: 12px 16px;
    }
    .missed-chip {
      margin-right: 8px;
      margin-bottom: 8px;
    }
    .empty-cell {
      padding: 28px 16px !important;
      text-align: center;
      color: #94a3b8;
      font-style: italic;
    }
    .confirm-strip {
      padding: 10px 18px;
      background-color: #fff1f2;
      border-bottom: 1px solid #fecdd3;
      color: #9f1239;
      font-size: 12px;
      font-weight: 700;
    }
    .legend-note {
      padding: 11px 16px;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <!-- LOGIN VIEW -->
  <div id="login-screen" class="hidden">
    <div class="login-wrap">
      <div class="login-brand">
        <div class="login-logo-box" id="login-logo-box">
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:#0d9488">
            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
            <polyline points="2 17 12 22 22 17"></polyline>
            <polyline points="2 12 12 17 22 12"></polyline>
          </svg>
        </div>
        <div class="login-pill">Multi-Tenant Fee &amp; Accounting Portal</div>
        <h1 class="login-title">Fee Management Platform</h1>
        <p class="login-subtitle">Secure cloud portal for institutional fee billing, collections, and audit governance.</p>
      </div>

      <div class="login-card">
        <div class="login-card-head">Sign In</div>
        <div id="login-error" class="login-alert login-alert-error hidden"></div>
        <div id="login-success" class="login-alert login-alert-ok hidden"></div>

        <!-- Standard login form -->
        <form id="login-form">
          <div class="login-field">
            <label class="login-label" for="login-identifier">Username or Registered Email</label>
            <div class="login-input-wrap">
              <svg class="login-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <input id="login-identifier" type="text" class="login-input" placeholder="e.g. admin or operator@school.edu" autocomplete="username" autocapitalize="none" autocorrect="off" required />
            </div>
          </div>

          <div class="login-field">
            <label class="login-label" for="login-password">Password</label>
            <div class="login-input-wrap">
              <svg class="login-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
              </svg>
              <input id="login-password" type="password" class="login-input login-input-pw" placeholder="••••••••••••" required />
              <button type="button" id="toggle-pw-btn" class="pw-toggle">Show</button>
            </div>
          </div>

          <div class="login-field">
            <label class="login-label" for="login-school-code">School / Institution Code <span style="color:#fb7185">*</span></label>
            <div class="login-input-wrap">
              <svg class="login-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="4" y1="9" x2="20" y2="9"></line>
                <line x1="4" y1="15" x2="20" y2="15"></line>
                <line x1="10" y1="3" x2="8" y2="21"></line>
                <line x1="16" y1="3" x2="14" y2="21"></line>
              </svg>
              <input id="login-school-code" type="text" class="login-input login-input-code mono" placeholder="e.g. ABC-101 or XYZ-789" autocapitalize="characters" autocorrect="off" required />
            </div>
            <div class="login-hint">Required to identify your institution workspace.</div>
          </div>

          <button type="submit" id="login-submit-btn" class="login-submit">Sign In to Workspace</button>
        </form>

        <!-- Forced password change form -->
        <form id="pw-change-form" class="hidden">
          <div style="margin-bottom:14px">
            <div style="font-size:15px;font-weight:700;color:#ffffff">Choose a new password</div>
            <div style="font-size:12px;color:#94a3b8;margin-top:4px">Your password was reset by support. Set a new one (8–20 characters) to continue.</div>
          </div>
          <div class="login-field">
            <label class="login-label" for="forced-pw-1">New password</label>
            <input id="forced-pw-1" type="password" class="login-input" style="padding-left:14px" required />
          </div>
          <div class="login-field">
            <label class="login-label" for="forced-pw-2">Repeat new password</label>
            <input id="forced-pw-2" type="password" class="login-input" style="padding-left:14px" required />
          </div>
          <button type="submit" id="pw-save-btn" class="login-submit">Save new password and continue</button>
          <button type="button" id="pw-cancel-btn" class="login-cancel">Cancel</button>
        </form>
      </div>
    </div>
  </div>

  <!-- AUTHENTICATED APP SHELL -->
  <div id="app-screen" class="hidden">
    <div id="mobile-bar" class="mobile-bar">
      <div class="mobile-bar-left">
        <button type="button" id="menu-toggle-btn" class="menu-btn" aria-label="Menu">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
        <span id="mobile-school-name" class="mobile-school-name">School Portal</span>
      </div>
      <div class="mobile-bar-right">
        <button type="button" id="mobile-signout-btn" class="mobile-signout-btn">Sign Out</button>
      </div>
    </div>

    <div id="drawer-backdrop" class="drawer-backdrop hidden"></div>

    <aside id="sidebar" class="sidebar">
      <div class="sidebar-inner">
        <div class="sidebar-brand">
          <div id="sidebar-logo" class="sidebar-logo">S</div>
          <div class="sidebar-school">
            <div id="sidebar-school-name" class="sidebar-school-title">School Portal</div>
            <div class="sidebar-school-sub">Campus Portal</div>
          </div>
        </div>

        <div class="nav-section-label">Attendance</div>
        <div id="sidebar-nav"></div>

        <div class="sidebar-user-box">
          <div id="user-card" class="user-card">
            <div id="user-display-name" class="user-name">Operator</div>
            <div id="user-username" class="user-meta">@operator</div>
            <div id="user-role-badge" class="user-role">User</div>
          </div>
          <button type="button" id="sidebar-signout-btn" class="sidebar-signout">Sign Out</button>
        </div>
      </div>
    </aside>

    <main class="main-area">
      <div class="card page-header">
        <h2 class="page-title">
          <span id="header-icon" class="page-title-icon">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
              <path d="m9 14 2 2 4-4"></path>
            </svg>
          </span>
          <span id="page-title-text">Take Attendance</span>
        </h2>
        <p id="page-subtitle-text" class="page-subtitle">Mark each class present, absent, late or on leave and save the whole class at once.</p>
        <div id="report-subtabs" class="report-subtabs hidden"></div>
      </div>

      <div id="global-error" class="banner banner-error hidden"></div>
      <div id="workspace-root"></div>
    </main>
  </div>

  <!-- BOOT SCREEN -->
  <div id="boot-screen" style="min-height:100vh;background:#0f172a;color:#cbd5e1;text-align:center;padding-top:120px;font-size:14px;">
    Restoring your session…
  </div>

  <script>
  (function () {
    'use strict';

    var MARK_WINDOW_DAYS = ${ATTENDANCE_MARK_WINDOW_DAYS};
    var STATUSES = ['Present', 'Absent', 'Late', 'Leave'];
    var STATUS_SHORT = { Present: 'P', Absent: 'A', Late: 'L', Leave: 'V' };
    var PRESETS = {
      teal:    { primary: '#0d9488', hover: '#0f766e', text: '#115e59', brandedBg: '#042424' },
      navy:    { primary: '#2563eb', hover: '#1d4ed8', text: '#1e40af', brandedBg: '#081734' },
      indigo:  { primary: '#6366f1', hover: '#4f46e5', text: '#3730a3', brandedBg: '#130f2c' },
      emerald: { primary: '#059669', hover: '#047857', text: '#065f46', brandedBg: '#022319' },
      amber:   { primary: '#d97706', hover: '#b45309', text: '#92400e', brandedBg: '#241004' },
      rose:    { primary: '#e11d48', hover: '#be123c', text: '#9f1239', brandedBg: '#240614' },
      slate:   { primary: '#334155', hover: '#1e293b', text: '#0f172a', brandedBg: '#131416' }
    };
    var TAB_META = {
      mark:      { title: 'Take Attendance',       subtitle: 'Mark each class present, absent, late or on leave and save the whole class at once.' },
      today:     { title: 'Day Overview',          subtitle: 'See which classes have taken attendance on a day, with totals per class.' },
      register:  { title: 'Attendance Register',   subtitle: 'Day-by-day register of a class for a month or any date range, with totals and percentage.' },
      absentees: { title: 'Frequent Absentees',    subtitle: 'Students with the most absences, or the longest runs of absences in a row.' },
      trends:    { title: 'Attendance Trends',     subtitle: 'Attendance percentage by week or month, for the whole school or one class.' }
    };

    var state = {
      user: null,
      institution: null,
      token: null,
      lastLoginPassword: '',
      tab: 'mark',
      classes: [],
      classId: '',
      date: isoToday(),
      filter: '',
      sheet: null,
      marks: {},
      dirty: false,
      loading: false,
      saving: false,
      notice: '',
      error: '',
      confirmClear: false,
      dayData: null,
      missed: [],
      regMonth: isoToday().slice(0, 7),
      reg: null,
      absFrom: shiftIsoDay(isoToday(), -29),
      absTo: isoToday(),
      minAbs: 3,
      absMode: 'total',
      absRows: [],
      trFrom: shiftIsoDay(isoToday(), -83),
      trTo: isoToday(),
      trClass: '',
      trBy: 'week',
      trendRows: []
    };

    function pad2(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function isoToday() {
      var d = new Date();
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    function shiftIsoDay(iso, delta) {
      var p = iso.split('-');
      var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + delta));
      return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
    }

    function daysInMonth(ym) {
      var p = ym.split('-');
      var y = Number(p[0]);
      var m = Number(p[1]);
      var count = new Date(Date.UTC(y, m, 0)).getUTCDate();
      var out = [];
      for (var i = 1; i <= count; i++) {
        out.push(ym + '-' + pad2(i));
      }
      return out;
    }

    function recentMonthList() {
      var now = new Date();
      var baseY = now.getFullYear();
      var baseM = now.getMonth();
      var out = [];
      var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (var offset = 1; offset >= -18; offset--) {
        var d = new Date(baseY, baseM + offset, 1);
        var val = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
        out.push({ value: val, label: names[d.getMonth()] + ' ' + d.getFullYear() });
      }
      return out;
    }

    function weekdayOf(iso) {
      var p = iso.split('-');
      return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))).getUTCDay();
    }

    function getPreset() {
      var colorKey = 'teal';
      if (state.institution && state.institution.themeConfig && state.institution.themeConfig.color && PRESETS[state.institution.themeConfig.color]) {
        colorKey = state.institution.themeConfig.color;
      }
      return PRESETS[colorKey];
    }

    function hasPerm(code) {
      var u = state.user;
      if (!u) return false;
      if (u.role === 'Admin') return true;
      var list = u.permissions || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i] === '*' || list[i] === code) return true;
      }
      return false;
    }

    function canAccessTab(tabName) {
      if (tabName === 'mark') return hasPerm('attendance.mark') || hasPerm('attendance.view');
      if (tabName === 'today') return hasPerm('attendance.mark') || hasPerm('attendance.view') || hasPerm('attendance.report') || hasPerm('attendance.manage');
      return hasPerm('attendance.report') || hasPerm('attendance.manage');
    }

    function readSchoolCodeCookie() {
      try {
        return window.localStorage.getItem('skooler_last_school_code') || '';
      } catch (e) {
        return '';
      }
    }

    function saveSchoolCodeCookie(code) {
      try {
        if (code) window.localStorage.setItem('skooler_last_school_code', code);
      } catch (e) {}
    }

    function clearEl(el) {
      while (el.firstChild) {
        el.removeChild(el.firstChild);
      }
    }

    function el(tag, className, text) {
      var node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.appendChild(document.createTextNode(String(text)));
      return node;
    }

    function api(method, url, body, cb) {
      var finished = false;
      function done(err, data, status) {
        if (finished) return;
        finished = true;
        cb(err, data, status);
      }
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.withCredentials = true;
      try { xhr.timeout = 15000; } catch (e) {}
      xhr.setRequestHeader('Accept', 'application/json');
      if (state.token) {
        xhr.setRequestHeader('Authorization', 'Bearer ' + state.token);
      }
      if (state.user && state.user.institutionId) {
        xhr.setRequestHeader('X-Institution-Id', state.user.institutionId);
      }
      if (body !== null && body !== undefined) {
        xhr.setRequestHeader('Content-Type', 'application/json');
      }
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status === 0) {
          setTimeout(function () {
            done({ status: 0, message: 'Network error. Please check your connection to the server.' }, null, 0);
          }, 50);
          return;
        }
        var data = null;
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch (e) {
          data = null;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          done(null, data, xhr.status);
        } else {
          var msg = (data && (data.error || data.message)) || ('Request failed (' + xhr.status + ')');
          done({ status: xhr.status, message: msg, code: data && data.code }, data, xhr.status);
        }
      };
      xhr.onerror = function () {
        done({ status: 0, message: 'Network error. Please check your connection to the server.' }, null, 0);
      };
      xhr.ontimeout = function () {
        done({ status: 0, message: 'Server request timed out. Please try again.' }, null, 0);
      };
      xhr.send(body !== null && body !== undefined ? JSON.stringify(body) : null);
    }

    function showScreen(name) {
      document.getElementById('boot-screen').className = name === 'boot' ? '' : 'hidden';
      document.getElementById('login-screen').className = name === 'login' ? '' : 'hidden';
      document.getElementById('app-screen').className = name === 'app' ? '' : 'hidden';
    }

    function applyTheme() {
      var p = getPreset();
      var sbTheme = (state.institution && state.institution.themeConfig && state.institution.themeConfig.sidebarTheme) || 'dark';
      var sidebar = document.getElementById('sidebar');
      var mobileBar = document.getElementById('mobile-bar');
      var logo = document.getElementById('sidebar-logo');
      var headerIcon = document.getElementById('header-icon');
      if (headerIcon) headerIcon.style.color = p.primary;
      if (logo) logo.style.backgroundColor = p.primary;

      var bg = sbTheme === 'light' ? '#ffffff' : (sbTheme === 'branded' ? p.brandedBg : '#0f172a');
      var fg = sbTheme === 'light' ? '#0f172a' : '#f1f5f9';
      var border = sbTheme === 'light' ? '#e2e8f0' : '#1e293b';
      if (sidebar) {
        sidebar.style.backgroundColor = bg;
        sidebar.style.color = fg;
        sidebar.style.borderRightColor = border;
      }
      if (mobileBar) {
        mobileBar.style.backgroundColor = bg;
        mobileBar.style.color = fg;
        mobileBar.style.borderBottomColor = border;
      }
      var menuBtn = document.getElementById('menu-toggle-btn');
      if (menuBtn) {
        menuBtn.style.color = fg;
        menuBtn.style.borderColor = sbTheme === 'light' ? '#cbd5e1' : 'rgba(255,255,255,0.2)';
        menuBtn.style.backgroundColor = sbTheme === 'light' ? '#f8fafc' : 'rgba(255,255,255,0.08)';
      }
      var userCard = document.getElementById('user-card');
      if (userCard) {
        userCard.style.backgroundColor = sbTheme === 'light' ? '#f8fafc' : 'rgba(30,41,59,0.75)';
        userCard.style.borderColor = sbTheme === 'light' ? '#e2e8f0' : 'rgba(51,65,85,0.7)';
      }
    }

    function setDrawerOpen(open) {
      var sb = document.getElementById('sidebar');
      var bd = document.getElementById('drawer-backdrop');
      if (open) {
        sb.className = 'sidebar open';
        bd.className = 'drawer-backdrop';
      } else {
        sb.className = 'sidebar';
        bd.className = 'drawer-backdrop hidden';
      }
    }

    function renderSidebar() {
      var instName = (state.institution && state.institution.name) || (state.user && state.user.institutionName) || 'School Portal';
      document.getElementById('mobile-school-name').textContent = instName;
      document.getElementById('sidebar-school-name').textContent = instName;

      var logoEl = document.getElementById('sidebar-logo');
      clearEl(logoEl);
      var logoUrl = state.institution && state.institution.logoUrl ? String(state.institution.logoUrl) : '';
      var safeLogo = logoUrl && (logoUrl.indexOf('http://') === 0 || logoUrl.indexOf('https://') === 0 || logoUrl.indexOf('data:image/') === 0 || logoUrl.indexOf('/') === 0);
      if (safeLogo) {
        var img = document.createElement('img');
        img.src = logoUrl;
        img.alt = instName;
        img.onerror = function () {
          clearEl(logoEl);
          logoEl.appendChild(document.createTextNode(instName.charAt(0).toUpperCase() || 'S'));
        };
        logoEl.appendChild(img);
      } else {
        logoEl.appendChild(document.createTextNode(instName.charAt(0).toUpperCase() || 'S'));
      }

      document.getElementById('user-display-name').textContent = (state.user && state.user.name) || 'Operator';
      document.getElementById('user-username').textContent = '@' + ((state.user && state.user.username) || 'user');
      document.getElementById('user-role-badge').textContent = (state.user && state.user.role) || 'Custom';

      var nav = document.getElementById('sidebar-nav');
      clearEl(nav);
      var p = getPreset();
      var sbTheme = (state.institution && state.institution.themeConfig && state.institution.themeConfig.sidebarTheme) || 'dark';

      var items = [];
      if (canAccessTab('mark')) {
        items.push({ id: 'mark', label: hasPerm('attendance.mark') ? 'Take Attendance' : 'View Attendance' });
      }
      if (canAccessTab('today') || hasPerm('attendance.report') || hasPerm('attendance.manage')) {
        items.push({
          id: (hasPerm('attendance.report') || hasPerm('attendance.manage')) && (state.tab === 'register' || state.tab === 'absentees' || state.tab === 'trends') ? state.tab : 'today',
          isReportGroup: true,
          label: (hasPerm('attendance.report') || hasPerm('attendance.manage')) ? 'Attendance Reports' : 'Day Overview'
        });
      }

      for (var i = 0; i < items.length; i++) {
        (function (item) {
          var isReportActive = item.isReportGroup && (state.tab === 'today' || state.tab === 'register' || state.tab === 'absentees' || state.tab === 'trends');
          var isActive = item.id === state.tab || isReportActive;
          var btn = el('button', 'nav-btn' + (isActive ? ' active' : ''), item.label);
          btn.type = 'button';
          if (isActive) {
            btn.style.backgroundColor = p.primary;
            btn.style.color = '#ffffff';
          } else {
            btn.style.color = sbTheme === 'light' ? '#334155' : '#cbd5e1';
          }
          btn.onclick = function () {
            setDrawerOpen(false);
            switchTab(item.id);
          };
          nav.appendChild(btn);
        })(items[i]);
      }

      if (items.length === 0) {
        nav.appendChild(el('div', '', 'No attendance permissions'));
      }
    }

    function renderHeader() {
      var meta = TAB_META[state.tab] || TAB_META.mark;
      var title = state.tab === 'mark' && !hasPerm('attendance.mark') ? 'View Attendance' : meta.title;
      document.getElementById('page-title-text').textContent = title;
      document.getElementById('page-subtitle-text').textContent = meta.subtitle;

      var subtabs = document.getElementById('report-subtabs');
      clearEl(subtabs);
      var isReportView = state.tab === 'today' || state.tab === 'register' || state.tab === 'absentees' || state.tab === 'trends';
      var allowed = [];
      if (canAccessTab('today')) allowed.push({ id: 'today', label: 'Day Overview' });
      if (canAccessTab('register')) allowed.push({ id: 'register', label: 'Register' });
      if (canAccessTab('absentees')) allowed.push({ id: 'absentees', label: 'Frequent Absentees' });
      if (canAccessTab('trends')) allowed.push({ id: 'trends', label: 'Trends' });

      if (isReportView && allowed.length > 1) {
        subtabs.className = 'report-subtabs';
        var p = getPreset();
        for (var i = 0; i < allowed.length; i++) {
          (function (t) {
            var active = state.tab === t.id;
            var b = el('button', 'subtab-btn' + (active ? ' active' : ''), t.label);
            b.type = 'button';
            if (active) b.style.color = p.text;
            b.onclick = function () { switchTab(t.id); };
            subtabs.appendChild(b);
          })(allowed[i]);
        }
      } else {
        subtabs.className = 'report-subtabs hidden';
      }
    }

    function renderErrorBanner() {
      var box = document.getElementById('global-error');
      if (state.error) {
        box.textContent = state.error;
        box.className = 'banner banner-error';
      } else {
        box.textContent = '';
        box.className = 'banner banner-error hidden';
      }
    }

    function buildDateControls(val, onChange, maxDate) {
      var wrap = el('span', 'toolbar-item');
      var lbl = el('span', 'field-label', 'Date:');
      lbl.style.fontSize = '12px';
      wrap.appendChild(lbl);

      var prevBtn = el('button', 'btn btn-sm', '<');
      prevBtn.type = 'button';
      prevBtn.title = 'Previous day';
      prevBtn.style.marginRight = '4px';
      prevBtn.onclick = function () { onChange(shiftIsoDay(val, -1)); };
      wrap.appendChild(prevBtn);

      var inp = document.createElement('input');
      inp.type = 'date';
      inp.value = val;
      if (maxDate) inp.max = maxDate;
      inp.className = 'field-input';
      inp.style.marginRight = '4px';
      inp.onchange = function () {
        if (inp.value) onChange(inp.value);
      };
      wrap.appendChild(inp);

      var nextBtn = el('button', 'btn btn-sm', '>');
      nextBtn.type = 'button';
      nextBtn.title = 'Next day';
      nextBtn.style.marginRight = '4px';
      if (maxDate && val >= maxDate) nextBtn.disabled = true;
      nextBtn.onclick = function () {
        var nx = shiftIsoDay(val, 1);
        if (!maxDate || nx <= maxDate) onChange(nx);
      };
      wrap.appendChild(nextBtn);

      var todayStr = isoToday();
      if (val !== todayStr) {
        var todayBtn = el('button', 'btn btn-sm', 'Today');
        todayBtn.type = 'button';
        todayBtn.onclick = function () { onChange(todayStr); };
        wrap.appendChild(todayBtn);
      }

      return wrap;
    }

    function buildClassSelect(val, onChange, includeAll) {
      var item = el('span', 'toolbar-item');
      var box = el('span', 'field-box');
      box.appendChild(el('span', 'field-label', 'Class:'));
      var sel = document.createElement('select');
      sel.className = 'field-select';
      if (includeAll) {
        var allOpt = document.createElement('option');
        allOpt.value = '';
        allOpt.textContent = 'All classes';
        sel.appendChild(allOpt);
      }
      for (var i = 0; i < state.classes.length; i++) {
        var c = state.classes[i];
        var opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = includeAll ? c.name : (c.name + ' (' + c.activeStudents + ')');
        if (c.id === val) opt.selected = true;
        sel.appendChild(opt);
      }
      if (includeAll && !val) sel.value = '';
      sel.onchange = function () { onChange(sel.value); };
      box.appendChild(sel);
      item.appendChild(box);
      return item;
    }

    function buildStatusChip(cls, text) {
      return el('span', 'chip ' + cls, text);
    }

    function renderMarkTab(root) {
      var p = getPreset();
      var card = el('div', 'card');
      var bar = el('div', 'toolbar');

      var canMark = hasPerm('attendance.mark');
      var canManage = hasPerm('attendance.manage');
      var canEditPast = hasPerm('attendance.edit');
      var todayStr = isoToday();
      var earliestOpen = shiftIsoDay(todayStr, -MARK_WINDOW_DAYS);
      var maxDate = shiftIsoDay(todayStr, 1);
      var dateLocked = canMark && !canEditPast && state.date < earliestOpen;
      var dateFuture = state.date > maxDate;
      var monthLockedForMe = !!(state.sheet && state.sheet.monthLocked) && !canManage;
      var canEditSheet = canMark && !dateLocked && !dateFuture && !monthLockedForMe && !(state.sheet && state.sheet.beforeStart);

      bar.appendChild(buildClassSelect(state.classId, function (id) {
        state.classId = id;
        loadSheet();
      }, false));

      bar.appendChild(buildDateControls(state.date, function (d) {
        state.date = d;
        loadSheet();
      }, maxDate));

      if (state.sheet && !state.sheet.closed && state.sheet.students && state.sheet.students.length > 0) {
        var sItem = el('span', 'toolbar-item search-wrap');
        var sInput = document.createElement('input');
        sInput.type = 'text';
        sInput.className = 'field-input search-input';
        sInput.placeholder = 'Search student by name or reg #';
        sInput.value = state.filter;
        sInput.oninput = function () {
          state.filter = sInput.value;
          renderWorkspace();
          var refocus = document.getElementById('legacy-student-search');
          if (refocus) {
            refocus.focus();
            try { refocus.setSelectionRange(refocus.value.length, refocus.value.length); } catch (e) {}
          }
        };
        sInput.id = 'legacy-student-search';
        sItem.appendChild(sInput);
        if (state.filter) {
          var clr = el('button', 'search-clear', '×');
          clr.type = 'button';
          clr.onclick = function () {
            state.filter = '';
            renderWorkspace();
          };
          sItem.appendChild(clr);
        }
        bar.appendChild(sItem);
      }

      if (state.sheet && !state.sheet.closed) {
        var counts = { Present: 0, Absent: 0, Late: 0, Leave: 0 };
        var markKeys = Object.keys(state.marks);
        for (var k = 0; k < markKeys.length; k++) {
          var stVal = state.marks[markKeys[k]].status;
          if (counts[stVal] !== undefined) counts[stVal]++;
        }
        var chips = el('div', '');
        chips.style.marginTop = '4px';
        chips.appendChild(buildStatusChip('chip-present', 'Present ' + counts.Present));
        chips.appendChild(buildStatusChip('chip-absent', 'Absent ' + counts.Absent));
        chips.appendChild(buildStatusChip('chip-late', 'Late ' + counts.Late));
        chips.appendChild(buildStatusChip('chip-leave', 'Leave ' + counts.Leave));

        if (canEditSheet && canManage && state.sheet.taken) {
          var clrDayBtn = el('button', 'btn btn-sm btn-danger', 'Clear this day');
          clrDayBtn.type = 'button';
          clrDayBtn.style.marginLeft = '6px';
          clrDayBtn.onclick = function () {
            state.confirmClear = true;
            renderWorkspace();
          };
          chips.appendChild(clrDayBtn);
        }
        bar.appendChild(chips);
      }

      card.appendChild(bar);

      if (state.confirmClear) {
        var cStrip = el('div', 'confirm-strip');
        cStrip.appendChild(el('span', '', 'Remove all saved marks for this class on ' + state.date + '? '));
        var yesBtn = el('button', 'btn btn-sm btn-danger', 'Yes, clear');
        yesBtn.type = 'button';
        yesBtn.style.marginLeft = '8px';
        yesBtn.onclick = function () {
          state.confirmClear = false;
          clearDayMarks();
        };
        var noBtn = el('button', 'btn btn-sm', 'Cancel');
        noBtn.type = 'button';
        noBtn.style.marginLeft = '6px';
        noBtn.onclick = function () {
          state.confirmClear = false;
          renderWorkspace();
        };
        cStrip.appendChild(yesBtn);
        cStrip.appendChild(noBtn);
        card.appendChild(cStrip);
      }

      if (state.loading) {
        card.appendChild(el('div', 'banner banner-slate', 'Loading class sheet…'));
      }

      if (state.sheet) {
        var sh = state.sheet;
        if (sh.closed) {
          var closedText = (sh.closed.kind === 'holiday' ? ('Holiday: ' + sh.closed.name) : sh.closed.name) + '. Attendance cannot be taken on this day.';
          card.appendChild(el('div', 'banner banner-amber', closedText));
        }
        if (sh.beforeStart) {
          card.appendChild(el('div', 'banner banner-slate', 'Attendance in the app starts on ' + sh.startDate + '. Earlier dates are not marked or counted.'));
        }
        if (monthLockedForMe) {
          card.appendChild(el('div', 'banner banner-slate', 'The month ' + state.date.slice(0, 7) + ' is closed for attendance. It is shown read-only; changing it needs the manage-attendance permission.'));
        }
        if (sh.specialWorking) {
          card.appendChild(el('div', 'banner banner-sky', 'Special working day: ' + sh.specialWorking + '.'));
        }
        if (dateLocked) {
          card.appendChild(el('div', 'banner banner-slate', 'This day is older than ' + MARK_WINDOW_DAYS + ' day(s). Changing it needs the edit-past-attendance permission, so it is shown read-only.'));
        }

        if (!sh.closed) {
          var allStudents = sh.students || [];
          var q = (state.filter || '').trim().toLowerCase();
          var visible = [];
          for (var i = 0; i < allStudents.length; i++) {
            var stu = allStudents[i];
            if (!q || (String(stu.name || '') + ' ' + String(stu.regNo || '')).toLowerCase().indexOf(q) !== -1) {
              visible.push({ student: stu, serial: i + 1 });
            }
          }

          var scroll = el('div', 'table-scroll');
          var tbl = el('table', 'att-table');
          var thead = document.createElement('thead');
          var htr = document.createElement('tr');
          var h1 = el('th', 'text-center', 'Sr #');
          h1.style.width = '54px';
          htr.appendChild(h1);
          htr.appendChild(el('th', '', 'Reg #'));
          htr.appendChild(el('th', '', 'Student'));
          htr.appendChild(el('th', '', 'Father name'));
          htr.appendChild(el('th', '', 'Attendance'));
          thead.appendChild(htr);
          tbl.appendChild(thead);

          var tbody = document.createElement('tbody');
          if (visible.length === 0) {
            var etr = document.createElement('tr');
            var etd = el('td', 'empty-cell', allStudents.length === 0 ? 'No active students in this class.' : 'No student matches the search.');
            etd.colSpan = 5;
            etr.appendChild(etd);
            tbody.appendChild(etr);
          } else {
            for (var r = 0; r < visible.length; r++) {
              (function (rowObj) {
                var st = rowObj.student;
                var tr = document.createElement('tr');
                if (st.notStarted) tr.style.backgroundColor = '#f8fafc';

                var tdSr = el('td', 'text-center', String(rowObj.serial));
                tdSr.style.color = '#64748b';
                tr.appendChild(tdSr);

                var tdReg = el('td', 'mono', st.regNo || '');
                tdReg.style.color = st.notStarted ? '#94a3b8' : '#475569';
                tr.appendChild(tdReg);

                var tdName = el('td', '', st.name || '');
                tdName.style.fontWeight = '700';
                tdName.style.color = st.notStarted ? '#64748b' : '#0f172a';
                tr.appendChild(tdName);

                var tdFather = el('td', '', st.fatherName || '');
                tdFather.style.color = st.notStarted ? '#94a3b8' : '#475569';
                tr.appendChild(tdFather);

                var tdAtt = document.createElement('td');
                var m = state.marks[st.id];
                if (st.notStarted || !m) {
                  tdAtt.appendChild(buildStatusChip('chip-muted', st.startFrom ? ('Attendance starts ' + st.startFrom) : 'Not started'));
                } else {
                  var grp = el('div', 'status-group');
                  for (var sIdx = 0; sIdx < STATUSES.length; sIdx++) {
                    (function (stName) {
                      var isOn = m.status === stName;
                      var b = el('button', 'st-btn' + (isOn ? (' st-' + stName) : ''), stName);
                      b.type = 'button';
                      b.disabled = !canEditSheet;
                      b.onclick = function () {
                        if (!canEditSheet) return;
                        state.marks[st.id].status = stName;
                        state.dirty = true;
                        state.notice = '';
                        renderWorkspace();
                      };
                      grp.appendChild(b);
                    })(STATUSES[sIdx]);
                  }
                  tdAtt.appendChild(grp);
                }
                tr.appendChild(tdAtt);
                tbody.appendChild(tr);
              })(visible[r]);
            }
          }
          tbl.appendChild(tbody);
          scroll.appendChild(tbl);
          card.appendChild(scroll);

          if (canEditSheet && allStudents.length > 0) {
            var sbar = el('div', 'save-bar');
            var saveBtn = el('button', 'btn btn-primary', state.saving ? 'Saving…' : (sh.taken ? 'Update attendance' : 'Save attendance'));
            saveBtn.type = 'button';
            saveBtn.style.backgroundColor = p.primary;
            saveBtn.style.borderColor = p.primary;
            saveBtn.disabled = state.saving;
            saveBtn.onclick = function () { saveSheet(); };
            sbar.appendChild(saveBtn);

            if (state.dirty) {
              sbar.appendChild(el('span', 'save-status text-amber', 'Unsaved changes'));
            } else if (state.notice) {
              sbar.appendChild(el('span', 'save-status text-emerald', state.notice));
            }
            card.appendChild(sbar);
          }
        }
      }

      root.appendChild(card);
    }

    function renderDayTab(root) {
      var card = el('div', 'card');
      var bar = el('div', 'toolbar');
      bar.appendChild(buildDateControls(state.date, function (d) {
        state.date = d;
        loadDay();
      }, shiftIsoDay(isoToday(), 1)));

      if (state.dayData && state.dayData.closed) {
        bar.appendChild(buildStatusChip('chip-muted', 'Closed: ' + state.dayData.closed.name));
      }
      card.appendChild(bar);

      var scroll = el('div', 'table-scroll');
      var tbl = el('table', 'att-table');
      var thead = document.createElement('thead');
      var htr = document.createElement('tr');
      htr.appendChild(el('th', '', 'Class'));
      htr.appendChild(el('th', '', 'Status'));
      htr.appendChild(el('th', 'text-right', 'Present'));
      htr.appendChild(el('th', 'text-right', 'Late'));
      htr.appendChild(el('th', 'text-right', 'Absent'));
      htr.appendChild(el('th', 'text-right', 'Leave'));
      thead.appendChild(htr);
      tbl.appendChild(thead);

      var tbody = document.createElement('tbody');
      var classesList = (state.dayData && state.dayData.classes) || [];
      if (classesList.length === 0) {
        var etr = document.createElement('tr');
        var etd = el('td', 'empty-cell', 'No classes.');
        etd.colSpan = 6;
        etr.appendChild(etd);
        tbody.appendChild(etr);
      } else {
        for (var i = 0; i < classesList.length; i++) {
          var c = classesList[i];
          var tr = document.createElement('tr');
          var tdName = el('td', '', c.name);
          tdName.style.fontWeight = '700';
          tdName.style.color = '#0f172a';
          tr.appendChild(tdName);

          var tdStatus = document.createElement('td');
          if (state.dayData && state.dayData.closed) {
            tdStatus.appendChild(buildStatusChip('chip-muted', 'Closed'));
          } else if (c.taken) {
            tdStatus.appendChild(buildStatusChip('chip-present', 'Taken'));
          } else if (state.dayData && state.date < state.dayData.today) {
            tdStatus.appendChild(buildStatusChip('chip-absent', 'Missed'));
          } else {
            tdStatus.appendChild(buildStatusChip('chip-late', 'Not taken'));
          }
          tr.appendChild(tdStatus);
          tr.appendChild(el('td', 'text-right', c.present));
          tr.appendChild(el('td', 'text-right', c.late));
          var tdAbs = el('td', 'text-right text-rose', c.absent);
          tdAbs.style.fontWeight = '700';
          tr.appendChild(tdAbs);
          tr.appendChild(el('td', 'text-right', c.leave));
          tbody.appendChild(tr);
        }
      }
      tbl.appendChild(tbody);
      scroll.appendChild(tbl);
      card.appendChild(scroll);

      if (state.missed && state.missed.length > 0) {
        var mBox = el('div', 'missed-box');
        mBox.appendChild(el('div', 'missed-head', 'Attendance not taken in the last 14 working days (' + state.missed.length + ')'));
        var mList = el('div', 'missed-list');
        for (var j = 0; j < state.missed.length; j++) {
          (function (m) {
            var mb = el('button', 'btn btn-sm missed-chip', m.className + ' · ' + m.date.slice(5));
            mb.type = 'button';
            mb.onclick = function () {
              state.classId = m.classId;
              state.date = m.date;
              switchTab(hasPerm('attendance.mark') ? 'mark' : 'today');
            };
            mList.appendChild(mb);
          })(state.missed[j]);
        }
        mBox.appendChild(mList);
        card.appendChild(mBox);
      }

      root.appendChild(card);
    }

    function renderRegisterTab(root) {
      var card = el('div', 'card');
      var bar = el('div', 'toolbar');

      bar.appendChild(buildClassSelect(state.classId, function (id) {
        state.classId = id;
        loadRegister();
      }, false));

      var mItem = el('span', 'toolbar-item');
      var mBox = el('span', 'field-box');
      mBox.appendChild(el('span', 'field-label', 'Month:'));
      var mSel = document.createElement('select');
      mSel.className = 'field-select';
      var months = recentMonthList();
      for (var i = 0; i < months.length; i++) {
        var opt = document.createElement('option');
        opt.value = months[i].value;
        opt.textContent = months[i].label;
        if (months[i].value === state.regMonth) opt.selected = true;
        mSel.appendChild(opt);
      }
      mSel.onchange = function () {
        state.regMonth = mSel.value;
        loadRegister();
      };
      mBox.appendChild(mSel);
      mItem.appendChild(mBox);
      bar.appendChild(mItem);
      card.appendChild(bar);

      if (state.reg) {
        var reg = state.reg;
        var days = daysInMonth(state.regMonth);
        var holMap = {};
        var wdMap = {};
        var offMap = {};
        for (var hi = 0; hi < (reg.holidays || []).length; hi++) holMap[reg.holidays[hi]] = true;
        for (var wi = 0; wi < (reg.workingDays || []).length; wi++) wdMap[reg.workingDays[wi]] = true;
        for (var oi = 0; oi < (reg.offDays || []).length; oi++) offMap[Number(reg.offDays[oi])] = true;
        var closedCode = function (d) {
          if (holMap[d]) return 'H';
          if (offMap[weekdayOf(d)] && !wdMap[d]) return 'W';
          return '';
        };

        var scroll = el('div', 'table-scroll');
        var tbl = el('table', 'att-table');
        var thead = document.createElement('thead');
        var htr = document.createElement('tr');
        htr.appendChild(el('th', '', 'Reg #'));
        htr.appendChild(el('th', '', 'Student'));
        for (var di = 0; di < days.length; di++) {
          var thd = el('th', 'text-center', String(Number(days[di].slice(8))));
          if (closedCode(days[di])) thd.style.color = '#94a3b8';
          htr.appendChild(thd);
        }
        htr.appendChild(el('th', 'text-center', 'P'));
        htr.appendChild(el('th', 'text-center', 'L'));
        htr.appendChild(el('th', 'text-center', 'A'));
        htr.appendChild(el('th', 'text-center', 'V'));
        htr.appendChild(el('th', 'text-center', '%'));
        thead.appendChild(htr);
        tbl.appendChild(thead);

        var tbody = document.createElement('tbody');
        var stus = reg.students || [];
        if (stus.length === 0) {
          var etr = document.createElement('tr');
          var etd = el('td', 'empty-cell', 'No students.');
          etd.colSpan = days.length + 7;
          etr.appendChild(etd);
          tbody.appendChild(etr);
        } else {
          for (var si = 0; si < stus.length; si++) {
            var st = stus[si];
            var marks = (reg.marks && reg.marks[st.id]) || {};
            var tr = document.createElement('tr');
            tr.appendChild(el('td', 'mono', st.regNo || ''));
            var tdN = el('td', '', st.name || '');
            tdN.style.fontWeight = '700';
            tdN.style.whiteSpace = 'nowrap';
            tr.appendChild(tdN);

            var cnt = { Present: 0, Late: 0, Absent: 0, Leave: 0 };
            for (var dIdx = 0; dIdx < days.length; dIdx++) {
              var d = days[dIdx];
              var cm = closedCode(d);
              var cellText = '';
              if (cm) {
                cellText = cm;
              } else if (st.startFrom && d < st.startFrom) {
                cellText = '-';
              } else if (marks[d]) {
                cellText = STATUS_SHORT[marks[d]] || '';
                if (cnt[marks[d]] !== undefined) cnt[marks[d]]++;
              }
              var tdc = el('td', 'text-center', cellText);
              if (cm) tdc.style.color = '#94a3b8';
              else if (cellText === 'A') { tdc.style.color = '#e11d48'; tdc.style.fontWeight = '700'; }
              else if (cellText === 'L') { tdc.style.color = '#d97706'; tdc.style.fontWeight = '700'; }
              tr.appendChild(tdc);
            }
            var denom = cnt.Present + cnt.Late + cnt.Absent;
            var pct = denom > 0 ? Math.round(((cnt.Present + cnt.Late) / denom) * 100) + '%' : '-';
            tr.appendChild(el('td', 'text-center', cnt.Present));
            tr.appendChild(el('td', 'text-center', cnt.Late));
            tr.appendChild(el('td', 'text-center', cnt.Absent));
            tr.appendChild(el('td', 'text-center', cnt.Leave));
            var tdPct = el('td', 'text-center', pct);
            tdPct.style.fontWeight = '700';
            tr.appendChild(tdPct);
            tbody.appendChild(tr);
          }
        }
        tbl.appendChild(tbody);
        scroll.appendChild(tbl);
        card.appendChild(scroll);
      }

      card.appendChild(el('div', 'legend-note', "P Present, L Late, A Absent, V Leave, H Holiday, W Weekly off, - before the student's attendance start. % = (Present + Late) / (Present + Late + Absent)."));
      root.appendChild(card);
    }

    function renderAbsenteesTab(root) {
      var card = el('div', 'card');
      var bar = el('div', 'toolbar');
      bar.appendChild(buildDateControls(state.absFrom, function (d) { state.absFrom = d; loadAbsentees(); }, isoToday()));
      bar.appendChild(buildDateControls(state.absTo, function (d) { state.absTo = d; loadAbsentees(); }, isoToday()));

      var fItem = el('span', 'toolbar-item');
      var fBox = el('span', 'field-box');
      fBox.appendChild(el('span', 'field-label', 'At least'));
      var nInp = document.createElement('input');
      nInp.type = 'number';
      nInp.min = '1';
      nInp.value = String(state.minAbs);
      nInp.style.width = '46px';
      nInp.style.border = '0';
      nInp.style.fontWeight = '700';
      nInp.onchange = function () {
        state.minAbs = Math.max(1, Number(nInp.value) || 1);
        renderWorkspace();
      };
      fBox.appendChild(nInp);
      var mSel = document.createElement('select');
      mSel.className = 'field-select';
      var optT = document.createElement('option'); optT.value = 'total'; optT.textContent = 'absences in total';
      var optS = document.createElement('option'); optS.value = 'streak'; optS.textContent = 'absences in a row';
      mSel.appendChild(optT);
      mSel.appendChild(optS);
      mSel.value = state.absMode;
      mSel.onchange = function () {
        state.absMode = mSel.value;
        renderWorkspace();
      };
      fBox.appendChild(mSel);
      fItem.appendChild(fBox);
      bar.appendChild(fItem);
      card.appendChild(bar);

      var rows = [];
      for (var i = 0; i < state.absRows.length; i++) {
        var r = state.absRows[i];
        var val = state.absMode === 'total' ? r.absent : r.longestStreak;
        if (val >= state.minAbs) rows.push(r);
      }
      rows.sort(function (a, b) {
        var diff = state.absMode === 'total' ? (b.absent - a.absent) : (b.longestStreak - a.longestStreak);
        return diff || (b.absent - a.absent);
      });

      var scroll = el('div', 'table-scroll');
      var tbl = el('table', 'att-table');
      var thead = document.createElement('thead');
      var htr = document.createElement('tr');
      htr.appendChild(el('th', '', 'Reg #'));
      htr.appendChild(el('th', '', 'Student'));
      htr.appendChild(el('th', '', 'Class'));
      htr.appendChild(el('th', 'text-right', 'Absent'));
      htr.appendChild(el('th', 'text-right', 'Longest in a row'));
      htr.appendChild(el('th', 'text-right', 'Now in a row'));
      htr.appendChild(el('th', 'text-right', 'Late'));
      htr.appendChild(el('th', 'text-right', 'Attendance %'));
      thead.appendChild(htr);
      tbl.appendChild(thead);

      var tbody = document.createElement('tbody');
      if (rows.length === 0) {
        var etr = document.createElement('tr');
        var etd = el('td', 'empty-cell', 'No students match.');
        etd.colSpan = 8;
        etr.appendChild(etd);
        tbody.appendChild(etr);
      } else {
        for (var j = 0; j < rows.length; j++) {
          var row = rows[j];
          var tr = document.createElement('tr');
          tr.appendChild(el('td', 'mono', row.regNo || ''));
          var tdS = el('td', '', row.name || '');
          tdS.style.fontWeight = '700';
          tr.appendChild(tdS);
          tr.appendChild(el('td', '', row.className || ''));
          var tdA = el('td', 'text-right text-rose', row.absent);
          tdA.style.fontWeight = '700';
          tr.appendChild(tdA);
          tr.appendChild(el('td', 'text-right', row.longestStreak));
          tr.appendChild(el('td', 'text-right' + (row.currentStreak >= 3 ? ' text-rose' : ''), row.currentStreak));
          tr.appendChild(el('td', 'text-right', row.late));
          var denom = (row.present || 0) + (row.late || 0) + (row.absent || 0);
          var pct = denom > 0 ? Math.round((((row.present || 0) + (row.late || 0)) / denom) * 100) + '%' : '-';
          tr.appendChild(el('td', 'text-right', pct));
          tbody.appendChild(tr);
        }
      }
      tbl.appendChild(tbody);
      scroll.appendChild(tbl);
      card.appendChild(scroll);
      root.appendChild(card);
    }

    function renderTrendsTab(root) {
      var card = el('div', 'card');
      var bar = el('div', 'toolbar');
      bar.appendChild(buildClassSelect(state.trClass, function (c) { state.trClass = c; loadTrends(); }, true));
      bar.appendChild(buildDateControls(state.trFrom, function (d) { state.trFrom = d; loadTrends(); }, isoToday()));
      bar.appendChild(buildDateControls(state.trTo, function (d) { state.trTo = d; loadTrends(); }, isoToday()));

      var bItem = el('span', 'toolbar-item');
      var bBox = el('span', 'field-box');
      bBox.appendChild(el('span', 'field-label', 'Group:'));
      var bSel = document.createElement('select');
      bSel.className = 'field-select';
      var ow = document.createElement('option'); ow.value = 'week'; ow.textContent = 'Weekly';
      var om = document.createElement('option'); om.value = 'month'; om.textContent = 'Monthly';
      bSel.appendChild(ow);
      bSel.appendChild(om);
      bSel.value = state.trBy;
      bSel.onchange = function () { state.trBy = bSel.value; loadTrends(); };
      bBox.appendChild(bSel);
      bItem.appendChild(bBox);
      bar.appendChild(bItem);
      card.appendChild(bar);

      var scroll = el('div', 'table-scroll');
      var tbl = el('table', 'att-table');
      var thead = document.createElement('thead');
      var htr = document.createElement('tr');
      htr.appendChild(el('th', '', 'Period'));
      htr.appendChild(el('th', 'text-right', 'Attendance %'));
      htr.appendChild(el('th', 'text-right', 'Present'));
      htr.appendChild(el('th', 'text-right', 'Late'));
      htr.appendChild(el('th', 'text-right', 'Absent'));
      htr.appendChild(el('th', 'text-right', 'Leave'));
      thead.appendChild(htr);
      tbl.appendChild(thead);

      var tbody = document.createElement('tbody');
      if (!state.trendRows || state.trendRows.length === 0) {
        var etr = document.createElement('tr');
        var etd = el('td', 'empty-cell', 'No attendance recorded in this range.');
        etd.colSpan = 6;
        etr.appendChild(etd);
        tbody.appendChild(etr);
      } else {
        for (var i = 0; i < state.trendRows.length; i++) {
          var t = state.trendRows[i];
          var tr = document.createElement('tr');
          var tdP = el('td', 'mono', t.period || '');
          tdP.style.fontWeight = '700';
          tr.appendChild(tdP);
          var denom = (t.present || 0) + (t.late || 0) + (t.absent || 0);
          var pct = denom > 0 ? Math.round((((t.present || 0) + (t.late || 0)) / denom) * 100) + '%' : '-';
          tr.appendChild(el('td', 'text-right', pct));
          tr.appendChild(el('td', 'text-right', t.present || 0));
          tr.appendChild(el('td', 'text-right', t.late || 0));
          tr.appendChild(el('td', 'text-right text-rose', t.absent || 0));
          tr.appendChild(el('td', 'text-right', t.leave || 0));
          tbody.appendChild(tr);
        }
      }
      tbl.appendChild(tbody);
      scroll.appendChild(tbl);
      card.appendChild(scroll);
      root.appendChild(card);
    }

    function renderWorkspace() {
      renderSidebar();
      renderHeader();
      renderErrorBanner();
      var root = document.getElementById('workspace-root');
      clearEl(root);

      if (!canAccessTab('mark') && !canAccessTab('today') && !canAccessTab('register')) {
        root.appendChild(el('div', 'card page-header', 'Your account does not have Attendance permissions. Please contact your school administrator.'));
        return;
      }

      if (state.tab === 'mark') renderMarkTab(root);
      else if (state.tab === 'today') renderDayTab(root);
      else if (state.tab === 'register') renderRegisterTab(root);
      else if (state.tab === 'absentees') renderAbsenteesTab(root);
      else if (state.tab === 'trends') renderTrendsTab(root);
    }

    function loadClasses(done) {
      api('GET', '/api/attendance/classes', null, function (err, data) {
        if (err) {
          state.error = err.message;
          renderErrorBanner();
          return;
        }
        state.classes = data || [];
        if (state.classes.length > 0 && !state.classId) {
          state.classId = state.classes[0].id;
        }
        if (done) done();
      });
    }

    function loadSheet() {
      if (!state.classId || !state.date) {
        renderWorkspace();
        return;
      }
      state.loading = true;
      state.error = '';
      state.confirmClear = false;
      renderWorkspace();
      var url = '/api/attendance/sheet?classId=' + encodeURIComponent(state.classId) + '&date=' + encodeURIComponent(state.date);
      api('GET', url, null, function (err, data) {
        state.loading = false;
        if (err) {
          state.sheet = null;
          state.error = err.message;
          renderWorkspace();
          return;
        }
        state.sheet = data;
        var nextMarks = {};
        var list = (data && data.students) || [];
        for (var i = 0; i < list.length; i++) {
          var st = list[i];
          if (!st.notStarted) {
            nextMarks[st.id] = { status: st.status || 'Present', remark: st.remark || '' };
          }
        }
        state.marks = nextMarks;
        state.dirty = false;
        renderWorkspace();
      });
    }

    function saveSheet() {
      if (!state.sheet || state.saving) return;
      state.saving = true;
      state.error = '';
      renderWorkspace();
      var marksList = [];
      var keys = Object.keys(state.marks);
      for (var i = 0; i < keys.length; i++) {
        var sid = keys[i];
        marksList.push({ studentId: sid, status: state.marks[sid].status, remark: state.marks[sid].remark });
      }
      api('POST', '/api/attendance/sheet', { classId: state.classId, date: state.date, marks: marksList }, function (err, out) {
        state.saving = false;
        if (err) {
          state.error = err.message;
          renderWorkspace();
          return;
        }
        var c = (out && out.counts) || { Present: 0, Absent: 0, Late: 0, Leave: 0 };
        state.notice = 'Saved: ' + c.Present + ' present, ' + c.Absent + ' absent, ' + c.Late + ' late, ' + c.Leave + ' leave.';
        state.dirty = false;
        loadSheet();
      });
    }

    function clearDayMarks() {
      state.error = '';
      var url = '/api/attendance/sheet?classId=' + encodeURIComponent(state.classId) + '&date=' + encodeURIComponent(state.date);
      api('DELETE', url, null, function (err) {
        if (err) {
          state.error = err.message;
          renderWorkspace();
          return;
        }
        state.notice = 'Attendance cleared for this day.';
        loadSheet();
      });
    }

    function loadDay() {
      state.error = '';
      api('GET', '/api/attendance/day?date=' + encodeURIComponent(state.date), null, function (err, data) {
        if (err) state.error = err.message;
        else state.dayData = data;
        api('GET', '/api/attendance/missed?from=' + encodeURIComponent(shiftIsoDay(isoToday(), -14)) + '&to=' + encodeURIComponent(shiftIsoDay(isoToday(), -1)), null, function (mErr, mData) {
          state.missed = (!mErr && mData && mData.missed) ? mData.missed : [];
          renderWorkspace();
        });
      });
    }

    function loadRegister() {
      if (!state.classId) return;
      state.error = '';
      api('GET', '/api/attendance/register?classId=' + encodeURIComponent(state.classId) + '&month=' + encodeURIComponent(state.regMonth), null, function (err, data) {
        if (err) { state.reg = null; state.error = err.message; }
        else state.reg = data;
        renderWorkspace();
      });
    }

    function loadAbsentees() {
      state.error = '';
      api('GET', '/api/attendance/summary?from=' + encodeURIComponent(state.absFrom) + '&to=' + encodeURIComponent(state.absTo) + '&streaks=1', null, function (err, data) {
        if (err) { state.absRows = []; state.error = err.message; }
        else state.absRows = data || [];
        renderWorkspace();
      });
    }

    function loadTrends() {
      state.error = '';
      var url = '/api/attendance/trend?from=' + encodeURIComponent(state.trFrom) + '&to=' + encodeURIComponent(state.trTo) + '&by=' + encodeURIComponent(state.trBy);
      if (state.trClass) url += '&classId=' + encodeURIComponent(state.trClass);
      api('GET', url, null, function (err, data) {
        if (err) { state.trendRows = []; state.error = err.message; }
        else state.trendRows = data || [];
        renderWorkspace();
      });
    }

    function switchTab(next) {
      if (!canAccessTab(next)) return;
      state.tab = next;
      state.error = '';
      state.notice = '';
      if (next === 'mark') loadSheet();
      else if (next === 'today') loadDay();
      else if (next === 'register') loadRegister();
      else if (next === 'absentees') loadAbsentees();
      else if (next === 'trends') loadTrends();
      else renderWorkspace();
    }

    function enterApp(user, inst, token) {
      state.user = user;
      state.institution = inst || null;
      if (token) state.token = token;
      applyTheme();
      showScreen('app');

      var defaultTab = canAccessTab('mark') ? 'mark' : (canAccessTab('today') ? 'today' : (canAccessTab('register') ? 'register' : 'mark'));
      state.tab = defaultTab;

      if (canAccessTab('mark') || canAccessTab('today') || canAccessTab('register')) {
        loadClasses(function () {
          switchTab(state.tab);
        });
      } else {
        renderWorkspace();
      }
    }

    function showLoginError(msg) {
      var box = document.getElementById('login-error');
      box.textContent = msg || '';
      box.className = msg ? 'login-alert login-alert-error' : 'login-alert login-alert-error hidden';
    }

    function showLoginSuccess(msg) {
      var box = document.getElementById('login-success');
      box.textContent = msg || '';
      box.className = msg ? 'login-alert login-alert-ok' : 'login-alert login-alert-ok hidden';
    }

    function setForcedPasswordMode(on) {
      document.getElementById('login-form').className = on ? 'hidden' : '';
      document.getElementById('pw-change-form').className = on ? '' : 'hidden';
    }

    function doLogout() {
      api('POST', '/api/auth/logout', {}, function () {
        state.user = null;
        state.institution = null;
        state.token = null;
        state.sheet = null;
        state.marks = {};
        state.classes = [];
        state.classId = '';
        state.dirty = false;
        state.error = '';
        state.notice = '';
        setDrawerOpen(false);
        setForcedPasswordMode(false);
        showLoginError('');
        showLoginSuccess('');
        document.getElementById('login-password').value = '';
        showScreen('login');
      });
    }

    // Wire static controls
    document.getElementById('toggle-pw-btn').onclick = function () {
      var inp = document.getElementById('login-password');
      var btn = document.getElementById('toggle-pw-btn');
      if (inp.type === 'password') {
        inp.type = 'text';
        btn.textContent = 'Hide';
      } else {
        inp.type = 'password';
        btn.textContent = 'Show';
      }
    };

    document.getElementById('login-school-code').value = readSchoolCodeCookie();

    document.getElementById('login-form').onsubmit = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      showLoginError('');
      showLoginSuccess('');
      var idVal = document.getElementById('login-identifier').value.trim();
      var pwVal = document.getElementById('login-password').value;
      var codeVal = document.getElementById('login-school-code').value.trim().toUpperCase();
      var btn = document.getElementById('login-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Signing In...';
      api('POST', '/api/auth/login', { username: idVal, password: pwVal, institutionCode: codeVal }, function (err, res) {
        btn.disabled = false;
        btn.textContent = 'Sign In to Workspace';
        if (err || !res || !res.success) {
          showLoginError((err && err.message) || 'Login failed. Please check your credentials and try again.');
          return;
        }
        saveSchoolCodeCookie(codeVal);
        if (res.token) state.token = res.token;
        if (res.user && res.user.mustChangePassword) {
          state.user = res.user;
          state.institution = res.institution || null;
          state.lastLoginPassword = pwVal;
          setForcedPasswordMode(true);
          return;
        }
        enterApp(res.user, res.institution, res.token);
      });
      return false;
    };

    document.getElementById('pw-change-form').onsubmit = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      showLoginError('');
      var p1 = document.getElementById('forced-pw-1').value.trim();
      var p2 = document.getElementById('forced-pw-2').value.trim();
      if (p1.length < 8 || p1.length > 20) {
        showLoginError('Password must be 8 to 20 characters.');
        return false;
      }
      if (p1 !== p2) {
        showLoginError('The two passwords do not match.');
        return false;
      }
      var btn = document.getElementById('pw-save-btn');
      btn.disabled = true;
      btn.textContent = 'Saving…';
      api('POST', '/api/auth/change-password', { currentPassword: state.lastLoginPassword, newPassword: p1 }, function (err) {
        btn.disabled = false;
        btn.textContent = 'Save new password and continue';
        if (err) {
          showLoginError(err.message);
          return;
        }
        state.lastLoginPassword = '';
        if (state.user) state.user.mustChangePassword = false;
        setForcedPasswordMode(false);
        enterApp(state.user, state.institution, state.token);
      });
      return false;
    };

    document.getElementById('pw-cancel-btn').onclick = function () {
      doLogout();
    };
    document.getElementById('menu-toggle-btn').onclick = function () {
      var sb = document.getElementById('sidebar');
      setDrawerOpen(sb.className.indexOf('open') === -1);
    };
    document.getElementById('drawer-backdrop').onclick = function () {
      setDrawerOpen(false);
    };
    document.getElementById('sidebar-signout-btn').onclick = doLogout;
    document.getElementById('mobile-signout-btn').onclick = doLogout;

    // Boot: check existing session (with safety fallback so the boot screen can never stall)
    var bootDone = false;
    var bootFallback = setTimeout(function () {
      if (bootDone) return;
      bootDone = true;
      showScreen('login');
    }, 16000);

    showScreen('boot');
    api('GET', '/api/auth/me', null, function (err, res) {
      if (bootDone) return;
      bootDone = true;
      clearTimeout(bootFallback);
      if (!err && res && res.success && res.user) {
        if (res.user.mustChangePassword) {
          state.user = res.user;
          state.institution = res.institution || null;
          setForcedPasswordMode(true);
          showScreen('login');
          return;
        }
        enterApp(res.user, res.institution, null);
      } else {
        showScreen('login');
      }
    });
  })();
  </script>
</body>
</html>`;
}

export function registerLegacyAttendanceRoutes(app: express.Express): void {
  const html = buildLegacyAttendanceHtml();

  app.get('/attendance-lite', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(html);
  });

  app.get('/legacy', (_req, res) => {
    res.redirect(302, '/attendance-lite');
  });
}
