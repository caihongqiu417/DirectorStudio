"""Build two original, synthetic top-down reference PNGs for the map editor."""
from pathlib import Path
from math import sin, pi
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parent
resources = out.parents[1] / "Packages/com.cinematic.director/Runtime/Map/Resources"
palette = ["#9f966f", "#daba7e", "#3d7c8d", "#39634b", "#6f6b6a", "#7f5135", "#b64b41", "#4c5ba1"]
size = 512


def canyon():
    image = Image.new("RGB", (size, size), palette[0])
    d = ImageDraw.Draw(image)
    # Three routes connect the two opposing basins without assuming symmetry in the editor.
    forests = [
        [(21,108),(68,97),(105,135),(106,202),(73,237),(33,187)],
        [(112,248),(143,168),(236,100),(265,127),(221,199),(166,263)],
        [(162,310),(193,273),(231,280),(215,337),(178,360)],
        [(210,382),(260,297),(320,269),(353,281),(327,347),(280,396)],
        [(304,157),(338,109),(383,124),(375,159),(341,188)],
        [(362,235),(407,162),(454,184),(451,243),(413,294),(373,283)],
        [(347,380),(397,321),(448,286),(464,333),(419,397),(372,417)],
        [(98,65),(157,43),(215,47),(199,76),(136,89)],
    ]
    for pts in forests:
        d.polygon(pts, fill=palette[3])
    for pts in [[(42,274),(58,238),(80,247),(84,286),(65,317)],
                [(274,73),(303,44),(343,49),(328,82),(295,98)],
                [(241,423),(257,403),(309,397),(337,413),(297,432)],
                [(465,250),(484,225),(493,265),(477,288)]]:
        d.polygon(pts, fill=palette[4])
    river = [(i, int(70 + .69*i + 21*sin(i/49))) for i in range(-10,525,3)]
    d.line(river,fill=palette[2],width=33,joint="curve")
    trails = [[(57,449),(49,401),(51,109),(73,77),(121,59),(414,61),(454,61)],
              [(57,449),(103,398),(186,322),(276,246),(352,177),(454,61)],
              [(57,449),(119,458),(395,459),(441,436),(461,402),(462,123),(454,61)]]
    # Draw the routes on dry land while retaining the river shape under a narrow bridge.
    for pts in trails:
        lane = Image.new("1",image.size)
        ld = ImageDraw.Draw(lane)
        ld.line(pts,fill=1,width=17,joint="curve")
        for y in range(size):
            for x in range(size):
                if lane.getpixel((x,y)):
                    image.putpixel((x,y), Image.new("RGB",(1,1),palette[5] if image.getpixel((x,y))==(61,124,141) else palette[1]).getpixel((0,0)))
    d=ImageDraw.Draw(image)
    for x,y,c in [(56,449,7),(454,61,6)]:
        d.regular_polygon((x,y,24),8,rotation=22.5,fill=palette[c])
    return image


def island():
    im=Image.new("RGB",(size,size),palette[2])
    d=ImageDraw.Draw(im)
    d.polygon([(46,276),(65,190),(119,106),(194,82),(257,106),(310,69),(372,84),(410,153),(445,195),(427,266),(368,286),(350,366),(295,424),(223,433),(167,395),(128,352),(68,329)],fill=palette[0])
    for pts in [[(83,234),(106,160),(165,113),(192,145),(190,188),(155,231),(124,270)],
                [(230,269),(266,230),(322,221),(370,193),(384,220),(340,260),(307,306),(266,325)],
                [(266,378),(295,328),(331,313),(324,363),(296,402)]]:
        d.polygon(pts,fill=palette[3])
    d.polygon([(213,183),(254,110),(303,97),(348,122),(329,170),(271,209)],fill=palette[4])
    d.line([(75,293),(149,283),(175,319),(214,343),(254,336),(285,298),(344,257),(395,247)],fill=palette[1],width=13,joint="curve")
    d.polygon([(0,375),(60,355),(121,360),(162,387),(172,405),(116,384),(56,378)],fill=palette[0])
    d.line([(91,373),(110,334)],fill=palette[5],width=12)
    return im


for name, source in [("CanyonPlan", canyon()), ("IslandPlan", island())]:
    path=out/(name+".png")
    source.save(path,optimize=True)
    (resources/(name+".bytes")).write_bytes(path.read_bytes())
