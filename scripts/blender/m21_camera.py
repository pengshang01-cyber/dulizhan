"""从工作帧的口沿与外底二维边界估计相机。点坐标相对 1280 × 720 原帧。

每条记录为起始方位、杯口外沿像素点、外底可见部分像素点。合盖视频优先读杯底。
透视注册只用来匹配视角和裁切；照片拟合误差不等于杯身几何尺寸误差。
"""
import math
import numpy as np


OBSERVATIONS = {
    ("square-natural", 24): (3, [(420,178),(570,182),(687,189),(267,301),(253,369),(817,302),(827,392),(418,474),(570,477),(679,477)],
                             [(347,603),(386,616),(465,621),(590,624),(664,625),(719,613)]),
    ("square-natural", 49): (43, [(215,287),(290,241),(359,205),(495,165),(553,169),(674,216),(747,250),(848,338),(753,418),(663,471),(538,516),(414,489),(310,438),(234,391),(195,334)],
                             [(274,530),(342,569),(419,615),(492,654),(532,663),(582,651),(648,604),(712,555)]),
    ("square-natural", 122): (-12, [(246,279),(241,302),(322,231),(463,216),(580,207),(641,203),(759,267),(792,316),(829,404),(785,447),(688,468),(531,493),(433,505),(322,486),(280,446),(259,377)],
                              [(357,631),(408,652),(451,652),(524,639),(612,623),(710,607),(743,592)]),
    ("square-lid", 0): (0, [(437,155),(566,154),(714,155),(349,258),(349,350),(865,281),(881,379),(487,449),(633,451),(748,449)],
                        [(415,554),(455,578),(506,585),(607,585),(711,584),(769,578),(792,566)]),
    ("square-lid", 44): (43, [(282,235),(358,188),(438,148),(544,116),(678,166),(754,206),(881,291),(808,354),(738,397),(610,462),(519,461),(417,411),(335,362),(246,283)],
                         [(311,455),(376,509),(449,556),(517,599),(565,613),(623,603),(701,548),(779,493)]),
    ("square-lid", 153): (49, [(288,192),(371,146),(458,115),(569,98),(680,155),(760,195),(875,284),(811,331),(728,371),(593,429),(492,421),(404,374),(329,321),(272,251)],
                          [(332,420),(395,484),(453,534),(506,568),(554,576),(604,562),(689,521),(776,480)]),
    ("rect-natural", 24): (0, [(402,169),(570,169),(815,171),(910,180),(268,270),(259,305),(990,236),(1004,309),(428,358),(617,360),(824,360)],
                          [(383,540),(416,551),(510,552),(655,554),(795,555),(849,546),(877,521)]),
    ("rect-natural", 168): (57, [(339,200),(338,216),(393,169),(492,145),(570,127),(649,137),(741,180),(831,232),(905,279),(975,319),(979,345),(940,385),(862,409),(785,434),(697,446),(609,422),(526,367),(438,294)],
                           [(434,441),(488,487),(545,535),(600,580),(652,619),(691,639),(727,636),(780,614),(844,591)]),
    ("rect-pink", 22): (14, [(305,204),(389,170),(460,166),(604,180),(764,197),(857,204),(1006,245),(1016,265),(1004,340),(973,365),(899,388),(680,361),(512,345),(356,325),(278,278)],
                       [(398,525),(432,537),(525,548),(655,564),(794,585),(848,592),(884,577)]),
    ("rect-pink", 153): (34, [(413,225),(450,195),(518,159),(592,139),(655,139),(726,155),(837,185),(977,228),(1086,262),(1098,293),(1055,334),(1007,375),(938,407),(871,411),(753,384),(628,347),(506,307),(436,277)],
                        [(513,465),(587,497),(665,526),(757,560),(825,585),(865,597),(905,591),(950,568),(992,532)]),
}


def rounded_outline(w, d, h, radius):
    # 所有直边与四段圆弧都均匀采样，保留原图点在边缘上的任意位置。
    quarter = np.linspace(0, math.pi / 2, 81)
    points = []
    for i, (sx, sy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
        a = quarter + i * math.pi / 2
        points.extend(zip(sx * (w / 2 - radius) + radius * np.cos(a),
                          sy * (d / 2 - radius) + radius * np.sin(a)))
    vertices = np.array(points)
    # 近点求距用每条线段的连续投影，直边无需额外插值。
    return np.column_stack((vertices, np.full(len(vertices), h)))


def projection(parameters, world):
    az, el, scale, distance, cx, cy = parameters
    a, e = np.radians([az, el])
    right = np.array([np.cos(a), np.sin(a), 0])
    forward = np.array([np.sin(a)*np.cos(e), -np.cos(a)*np.cos(e), np.sin(e)])
    up = np.cross(forward, right)
    factor = scale * distance / (distance - world @ forward)
    return np.column_stack((cx + factor*(world @ right), cy - factor*(world @ up)))


def contour_residual(points, xy):
    # 向最近的二维边段投影，保留 x、y 两个方向的像素差。
    v = np.roll(xy, -1, axis=0) - xy
    q = points[:,None,:] - xy[None,:,:]
    t = np.clip((q*v).sum(axis=2) / np.maximum(1e-10,(v*v).sum(axis=1)), 0, 1)
    delta = q - t[:,:,None]*v
    index = (delta*delta).sum(axis=2).argmin(axis=1)
    return delta[np.arange(len(points)), index].flatten()


def fit(case, frame, dims, radii):
    w, d, base_w, base_d, h, lip_h = dims
    start, mouth, bottom = OBSERVATIONS[case,frame]
    traces = [rounded_outline(w,d,h/2-lip_h/2,radii[0]),
              rounded_outline(base_w,base_d,-h/2,radii[1])]
    pixels = [np.array(mouth), np.array(bottom)]
    def residual(p):
        return np.concatenate([contour_residual(pt, projection(p, ring))
                               for pt,ring in zip(pixels,traces)])
    p = np.array([start, 30., 6., 580., np.mean(mouth,axis=0)[0], np.mean(mouth,axis=0)[1]+h*2])
    lo = [start-20, 12, 3, 240, 100, 100]
    hi = [start+20, 58, 12, 3000, 1150, 650]
    # 阻尼最小二乘，对偏离轮廓较远的手工标记降权。
    steps = np.array([.03,.03,.002,.7,.05,.05])
    damp = .01
    for _ in range(85):
        r = residual(p)
        jac = np.column_stack([(residual(p + np.eye(6)[i]*step)-r)/step
                               for i,step in enumerate(steps)])
        weights = 1 / np.sqrt(1 + (r/4)**2)
        a = jac.T @ (weights[:,None]*jac)
        b = jac.T @ (weights*r)
        dp = np.linalg.solve(a + damp*np.diag(np.maximum(np.diag(a),1e-8)), -b)
        trial = np.clip(p+dp,lo,hi)
        if np.sum(np.sqrt(1+(residual(trial)/4)**2)) < np.sum(np.sqrt(1+(r/4)**2)):
            p, damp = trial, max(1e-5,damp/2)
            if max(abs(dp)) < .002:
                break
        else:
            damp = min(1e5, damp*3)
    r = residual(p).reshape(-1,2)
    return p, float(np.sqrt((r*r).sum(axis=1).mean()))
