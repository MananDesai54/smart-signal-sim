# Data and sources

## Bengaluru: signal timings (the main data)

- **What:** Bengaluru Traffic Police signal timing sheets for four junctions under Adugodi traffic police station: Koramangala Water Tank, BDA Junction, Aishwarya Junction (fixed timers) and Adugodi Junction (vehicle actuated). Each sheet gives the phases (which road and which turns go together), time-of-day plans for weekdays and Sundays, cycle times and a junction drawing.
- **File here:** `data/bengaluru/timings.json`, transcribed by hand. Every row was checked against the printed cycle time.
- **Known issue on the sheet itself:** Water Tank, weekday 11:00 to 16:00: the phases add up to 160 s but the printed cycle is 170 s. Kept as printed; the simulator uses the phase times.
- **Date and licence:** not known yet. The sheets are undated, so they may not be how these junctions run today. Bengaluru has since moved many junctions to adaptive signals (BATCS).
- **The number in the video:** Water Tank, weekdays 8:00 to 11:00: cycle 205 s, and the road from BDA Junction gets green only in phase 5 (60 s). So it can sit at red for up to 145 s each cycle.

## Pune: traffic counts (a small part)

- **What:** "Heterogeneous Traffic Count Dataset, Pune (Jan 2023)", A. Matange and J. Abraham, Mendeley Data, V1, doi:10.17632/xnf2k6n288.1. Licence CC BY 4.0.
- **Source of the footage:** Traffic Police Commissioner, Pune. Counts made by COEP Technological University with YOLO detection and tracking.
- **Coverage:** 8 cameras at Alankar Chowk, Jehangir Chowk and RTO Chowk, 11 to 18 January 2023, **9:00 to 12:00 only**. Classes: car, motorbike, bus, truck (no separate auto-rickshaw class).
- **How we used it:** `tools/aggregate_pune.py` turns the running counts into hourly flows (`data/pune/hourly.csv`); `tools/pune_profile.py` gives the vehicle mix (49% car, 38% motorbike, 4% bus, 8% truck, from 470,653 vehicles) and the morning level (about 1,900 to 2,000 vehicles an hour per camera).
- **What we did not do:** Pune counts are not this Bengaluru junction's traffic. We use them only for the mix and the morning level.

## Assumptions (not from data)

- Each road's traffic is in proportion to the green time the police plan gives it.
- Quiet and normal traffic levels (Pune has no data outside 9 to 12).
- Lane capacity: 0.45 PCU/s for a left or right turn, 0.75 PCU/s straight. Vehicle sizes in PCU: bike 0.4, car 1, bus and truck 2.5.
- Drivers who jump: patience 15 to 60 s, they mostly go when the green road has been empty for 5 s, a few push in anyway, and half of those behind a jumper follow. No public data exists for this; treat jump results as illustration.

## Background figures quoted in the video

- Challans unpaid: about 64% of 2025 challans unpaid (CARS24 report): https://www.cars24.com/article/why-64-of-indias-traffic-challans-go-unpaid/
- FASTag fine deduction proposed, not live: Delhi Transport Commissioner (2023): https://www.autocarpro.in/news-national/deduct-e-challan-fines-through-fastag-delhi-transport-commissioner-118194 ; Hyderabad police (2026): https://www.medianama.com/2026/08/223-hyderabad-police-traffic-fines-fastag/
- Bengaluru adaptive signals at about 169 junctions, 15 to 20% shorter travel time (police figures, not an independent study): https://www.deccanherald.com/amp/story/opinion/how-bengaluru-rewired-its-traffic-signals-to-beat-gridlock-3832080
