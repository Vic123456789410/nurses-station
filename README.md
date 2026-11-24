# Immobility Monitoring & PU Risk Alert System

A web-based nurses station application for monitoring patient immobility and alerting staff to pressure ulcer (PU) risk. Built as a final year project.

## Live Demo

[View Live App](https://vercel.com/immobility-monitoring-pu-risk-alert/nurses-station/8Zic63mtZGb62B6Q8ZpuQVALT5XW)

## Features

- Self-service accounts for nursing staff and personal caregivers
- Patient management with unique bed assignments
- Task tracking per patient (repositioning schedules)
- Shift notes for continuity of care
- Real-time alerts across devices using WebSockets
- Live device connection status, voltage, and movement readings
- Mobile responsive design

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React + Vite |
| Styling | Tailwind CSS |
| Routing | React Router |
| Backend & DB | Supabase (PostgreSQL) |
| Auth | Supabase Auth |
| Realtime | Supabase Realtime |
| Hosting | Vercel |

## Database Schema

- `patients` — name, bed number (unique), age, condition, status
- `tasks` — per-patient tasks with completion tracking
- `notes` — timestamped shift notes
- `alerts` — real-time broadcasts with severity levels

Apply the SQL in `supabase/migrations` to your Supabase project before using the app. New accounts automatically receive a profile and workspace, including when email confirmation is enabled. Personal accounts get a private workspace; facility accounts join the selected facility.

## ESP32 Piezo Sensor

The ESP32 piezo pad firmware and Supabase Edge Function are in [firmware/esp32](./firmware/esp32/README.md). The firmware expects a protected, conditioned analog signal on GPIO 32; do not connect a bare piezo disc directly to the ESP32.

## Running Locally

git clone https://github.com/Vic123456789410/nurses-station

npm install

Create a .env file at the project root:

VITE_SUPABASE_URL=https://vhyacxwyfdwifokehgkg.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZoeWFjeHd5ZmR3aWZva2VoZ2tnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2NDQ4NjEsImV4cCI6MjEwNTIyMDg2MX0.F9vEf3HrDJxQxyivygKzJ9dAyoHNXOIA6XnkSwwjEF0

Then run:

npm run dev

Open http://localhost:5173

## Author

Victory Kamuona & Chisomo Pumani
Malawi University of Business and Applied Sciences (MUBAS)
2026

## License

For academic use only.
