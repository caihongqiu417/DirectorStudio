using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;


public sealed partial class DirectorApp
{
    internal void RenderGazeTrial(DirectorProject trial,int frame,RenderTexture output)
    {
        try{
            EvaluateScene(trial,frame);
            DrawWristCamera(Stage.FilmCamera,output);
        }finally{EvaluateScene(Project,Frame);}
    }
}
