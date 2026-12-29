# Power Tab Editor GP7 export: the per-staff loop in from_pt2.cpp `continue`s before
# incrementing the staff index, so every later staff in that system is exported with
# the previous staff's tuning and notes (and "Invalid string number" errors).
import sys

p = sys.argv[1]
s = open(p).read()
old_a = """                active_players->getActivePlayers(location.getStaffIndex()).empty())
            {
                continue;
            }"""
old_b = """            if (tuning.getStringCount() != staff.getStringCount())
                continue; // Something is incorrect in the file..."""
inc = "location.setStaffIndex(location.getStaffIndex() + 1);"
assert s.count(old_a) == 1 and s.count(old_b) == 1, "from_pt2.cpp changed upstream: re-check the staff index fix"
s = s.replace(old_a, old_a.replace("continue;", inc + " continue;"))
s = s.replace(old_b, old_b.replace("continue;", "{ " + inc + " continue; }"))
open(p, "w").write(s)
