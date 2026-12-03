using UnityEditor;
public static class BuildHighProbe {
 public static void Build(){PrepareActors.PrepareFilmActor("Sakurada");PrepareActors.PrepareFilmActor("Shino");BuildProbe.Build();}
}
