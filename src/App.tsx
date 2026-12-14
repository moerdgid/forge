
import { useEffect, useState } from 'react';
import type { Exercise, ExerciseDataset } from './types/Exercise';

function App() {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/data/exercises.json')
      .then(response => {
        if (!response.ok) {
          throw new Error('Failed to fetch exercises');
        }
        return response.json();
      })
      .then((data: ExerciseDataset) => {
        setExercises(data.exercises);
      })
      .catch(error => {
        console.error('Failed to load exercises:', error);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  const filteredExercises = exercises.filter(exercise =>
    exercise.name_en.toLowerCase().includes(search.toLowerCase().trim())
  );

  return (
    <main>
      <h1>FORGE</h1>
      <p>Your personal fitness tracker</p>

      <h2>Exercise Library</h2>

      <input
        type="text"
        placeholder="Search exercises..."
        value={search}
        onChange={e => setSearch(e.target.value)}
      />

      {loading ? (
        <p>Loading exercises...</p>
      ) : (
        <>
          <p>{filteredExercises.length} exercises found</p>

          {filteredExercises.slice(0, 20).map(exercise => (
            <div key={exercise.id}>
              <h3>{exercise.name_en}</h3>

              <p>
                <strong>Primary:</strong>{' '}
                {exercise.primary_muscles.join(', ')}
              </p>

              <p>
                <strong>Secondary:</strong>{' '}
                {exercise.secondary_muscles.join(', ')}
              </p>
            </div>
          ))}

          {filteredExercises.length === 0 && (
            <p>No exercises found.</p>
          )}
        </>
      )}
    </main>
  );
}

export default App;
