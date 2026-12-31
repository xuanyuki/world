"""Island lunisolar calendar. A date contains four island minutes."""

TERMS = "立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至 小寒 大寒".split()
TRADITIONAL = {101:"春节", 115:"元宵", 505:"端午", 707:"七夕", 815:"中秋"}
LOCAL = {303:"壮族三月三", 624:"彝族火把节"}
FIXED = {(m-1)*30+d-1+i: (name, i) for m,d,name,span in (
    (3,12,"植树节",1), (4,15,"傣族泼水节",3), (7,15,"蒙古族那达慕",3),
    (9,15,"佤族新米节",1), (10,1,"国庆",1), (10,30,"万圣夜",1), (12,25,"圣诞",1)
) for i in range(span)}


def lunar(day, anchor):
    # One lunation is 29.53059 island dates. The entire local date
    # containing a conjunction belongs to the new month.
    epoch = round(anchor * 25000)
    epoch -= epoch / 25000 > anchor
    month_units = 2953059
    moon = epoch + ((day + 1)*100000 - 1 - epoch)//month_units*month_units
    start, end = moon//100000, (moon + month_units)//100000
    term = (end-16)//30
    return term//12+1, term%12+1, day-start+1, 15+30*term < start, end-start


def festival(day, anchor, *, legacy=False):
    _, month, number, leap, length = lunar(day, anchor)
    date = day % 360
    if month == 12 and number == length and lunar(day+1, anchor)[1] == 1:
        return "除夕"
    code = 0 if leap else month*100+number
    return (TRADITIONAL.get(code) or {60:"清明",315:"冬至"}.get(date)
            or LOCAL.get(code) or {180:"苗族赶秋节"}.get(date)
            or ("大雪" if legacy and date == 300 else None)
            or FIXED.get(date,(None,0))[0])


def marks(k, anchor, *, legacy=False):
    """Retain a replay frame even if a holiday falls between regular frames."""
    day = k//4
    notes = []
    if k%60 == 0:
        notes.append("节气 · " + TERMS[(day//15)%24])
    name = festival(day, anchor, legacy=legacy)
    # Qingming and the winter solstice retain their holiday artwork.
    # Replay old volumes verbatim before the recorded journal change.
    if name and not legacy and "节气 · " + name in notes:
        return notes
    if name and (not FIXED.get(day%360, (None,0))[1] or festival(day-1,anchor,legacy=legacy) != name):
        notes.append("节日 · " + name)
    return notes
